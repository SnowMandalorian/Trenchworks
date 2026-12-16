'use strict'
const { createHash } = require('node:crypto')

const HEADER = 84
const RECORD = 50
const A1_MAX = 256
const MIN_VERIFIED_TIP_DIAM_MM = 0.34
const PROVIDER = 'Resin2FDM Advanced'
const VERSION = '1.6.1'
const SHA = '38fe1528957f273bb86a6da70bbd440aa7ee8f4558b4b31276bf8acfb00624b3'

const sha256 = buf => createHash('sha256').update(buf).digest('hex')

function parseBinaryStl(buf, label) {
  if (!Buffer.isBuffer(buf) || buf.length < HEADER) {
    throw new Error(`Invalid ${label} STL header.`)
  }
  const facets = buf.readUInt32LE(80)
  if (!facets || buf.length !== HEADER + facets * RECORD) {
    throw new Error(`Invalid ${label} STL record length.`)
  }
  const coords = new Float32Array(facets * 9)
  let loX = Infinity, loY = Infinity, loZ = Infinity
  let hiX = -Infinity, hiY = -Infinity, hiZ = -Infinity
  for (let i = 0; i < facets; i++) {
    const base = HEADER + i * RECORD + 12
    for (let j = 0; j < 9; j++) {
      const v = buf.readFloatLE(base + j * 4)
      if (!Number.isFinite(v)) throw new Error(`Non-finite coordinate in ${label} STL.`)
      coords[i * 9 + j] = v
      const ax = j % 3
      if (ax === 0) { if (v < loX) loX = v; if (v > hiX) hiX = v }
      else if (ax === 1) { if (v < loY) loY = v; if (v > hiY) hiY = v }
      else { if (v < loZ) loZ = v; if (v > hiZ) hiZ = v }
    }
  }
  return { facets, coords, bounds: [[loX, loY, loZ], [hiX, hiY, hiZ]] }
}

function countLoosePartsAndVerifyMiniature(srcStl, miniStl) {
  // Fast hash-based vertex union-find on exact float32 bit patterns
  const vertMap = new Map()
  const parent = []
  const triFirstVert = new Int32Array(srcStl.facets)
  const find = x => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]]
      x = parent[x]
    }
    return x
  }
  const c = srcStl.coords
  for (let i = 0; i < srcStl.facets; i++) {
    const o = i * 9
    let r0 = -1
    for (let k = 0; k < 3; k++) {
      const p = o + k * 3
      const key = `${c[p]},${c[p + 1]},${c[p + 2]}`
      let idx = vertMap.get(key)
      if (idx === undefined) {
        idx = parent.length
        vertMap.set(key, idx)
        parent.push(idx)
      }
      if (k === 0) {
        triFirstVert[i] = idx
        r0 = find(idx)
      } else {
        const rk = find(idx)
        if (rk !== r0) parent[rk] = r0
      }
    }
  }
  const compFaces = new Map()
  for (let i = 0; i < srcStl.facets; i++) {
    const r = find(triFirstVert[i])
    compFaces.set(r, (compFaces.get(r) || 0) + 1)
  }
  if (compFaces.size < 2) {
    throw new Error('Could not separate miniature from supports (single welded or unsupported mesh).')
  }

  // Verify every miniature triangle matches a source triangle exactly (zero shift/scaling/LevelCube)
  const miniTriSet = new Set()
  const mc = miniStl.coords
  for (let i = 0; i < miniStl.facets; i++) {
    const o = i * 9
    miniTriSet.add(
      `${mc[o]},${mc[o + 1]},${mc[o + 2]}|${mc[o + 3]},${mc[o + 4]},${mc[o + 5]}|${mc[o + 6]},${mc[o + 7]},${mc[o + 8]}`
    )
  }
  let matched = 0
  for (let i = 0; i < srcStl.facets; i++) {
    const o = i * 9
    const k = `${c[o]},${c[o + 1]},${c[o + 2]}|${c[o + 3]},${c[o + 4]},${c[o + 5]}|${c[o + 6]},${c[o + 7]},${c[o + 8]}`
    if (miniTriSet.has(k)) matched++
  }
  if (matched < miniStl.facets || miniStl.facets >= srcStl.facets) {
    throw new Error('Miniature geometry was altered or could not be verified against the original STL.')
  }
  return { looseParts: compFaces.size }
}

function measureLocalSupportTipWidth(supCoords, cx, cy, cz) {
  // Collect unique vertices within 0.28 mm of contact point (cx, cy, cz)
  const seen = new Set()
  const pts = []
  const r2 = 0.28 * 0.28
  for (let i = 0; i < supCoords.length; i += 3) {
    const x = supCoords[i], y = supCoords[i + 1], z = supCoords[i + 2]
    const dx = x - cx, dy = y - cy, dz = z - cz
    if (dx * dx + dy * dy + dz * dz <= r2) {
      const key = `${x},${y},${z}`
      if (!seen.has(key)) {
        seen.add(key)
        pts.push([x, y, z])
      }
    }
  }
  if (pts.length < 4) return 0
  let mx = 0, my = 0, mz = 0
  for (const p of pts) { mx += p[0]; my += p[1]; mz += p[2] }
  mx /= pts.length; my /= pts.length; mz /= pts.length
  // Max pairwise XY/3D cross-section span within the contact neighborhood
  let maxDist2 = 0
  for (let i = 0; i < pts.length; i++) {
    const dx = pts[i][0] - mx, dy = pts[i][1] - my, dz = pts[i][2] - mz
    const d2 = dx * dx + dy * dy + dz * dz
    if (d2 > maxDist2) maxDist2 = d2
  }
  return 2 * Math.sqrt(maxDist2)
}

function verifyConvertedResin({ sourceBytes, miniatureBytes, supportsBytes, receipt }) {
  if (!receipt || receipt.provider !== PROVIDER || receipt.providerVersion !== VERSION || receipt.providerSHA256 !== SHA) {
    throw new Error('Local provider identity check failed.')
  }
  const sourceHash = sha256(sourceBytes)
  const miniHash = sha256(miniatureBytes)
  const supHash = sha256(supportsBytes)
  if (receipt.sourceSHA256 !== sourceHash || receipt.outputSHA256?.miniature !== miniHash || receipt.outputSHA256?.supports !== supHash) {
    throw new Error('Converted mesh checksums do not match the verified job receipt.')
  }

  const srcStl = parseBinaryStl(sourceBytes, 'source')
  const miniStl = parseBinaryStl(miniatureBytes, 'miniature')
  const supStl = parseBinaryStl(supportsBytes, 'supports')

  if (miniStl.facets < supStl.facets) {
    throw new Error('Ambiguous miniature vs support separation.')
  }

  const loZ = Math.min(miniStl.bounds[0][2], supStl.bounds[0][2])
  const hiZ = Math.max(miniStl.bounds[1][2], supStl.bounds[1][2])
  const spanX = Math.max(miniStl.bounds[1][0], supStl.bounds[1][0]) - Math.min(miniStl.bounds[0][0], supStl.bounds[0][0])
  const spanY = Math.max(miniStl.bounds[1][1], supStl.bounds[1][1]) - Math.min(miniStl.bounds[0][1], supStl.bounds[0][1])
  if (loZ < -0.20001 || loZ > 0.05) {
    throw new Error('Source supports are not grounded at Z = 0.')
  }
  if (Math.max(spanX, spanY, hiZ - loZ) > A1_MAX) {
    throw new Error('Converted assembly exceeds the 256 mm Bambu Lab A1 build volume.')
  }

  countLoosePartsAndVerifyMiniature(srcStl, miniStl)

  const contacts = Array.isArray(receipt.contacts) ? receipt.contacts : []
  if (contacts.length === 0) {
    throw new Error('No support-to-miniature contacts could be verified.')
  }

  let minTipWidth = Infinity
  for (const c of contacts) {
    const pt = c.contact
    if (!Array.isArray(pt) || pt.length !== 3) {
      throw new Error('Malformed contact coordinate in conversion receipt.')
    }
    const w = measureLocalSupportTipWidth(supStl.coords, pt[0], pt[1], pt[2])
    if (w < minTipWidth) minTipWidth = w
    if (w < MIN_VERIFIED_TIP_DIAM_MM) {
      throw new Error(`Support tip at (${pt[0].toFixed(2)}, ${pt[1].toFixed(2)}, ${pt[2].toFixed(2)}) is too thin (${w.toFixed(3)} mm < ${MIN_VERIFIED_TIP_DIAM_MM} mm) for 0.2 mm slicing.`)
    }
  }

  return {
    sourceSHA256: sourceHash,
    miniatureSHA256: miniHash,
    supportsSHA256: supHash,
    miniatureFaces: miniStl.facets,
    supportsFaces: supStl.facets,
    verifiedContacts: contacts.length,
    minVerifiedTipWidthMm: minTipWidth,
    modifiedTipsCount: Number(receipt.modifiedTipsCount || 0),
    untouchedTipsCount: Number(receipt.untouchedTipsCount || 0),
  }
}

module.exports = {
  verifyConvertedResin,
  MIN_VERIFIED_TIP_DIAM_MM,
  PROVIDER,
  VERSION,
  SHA,
}
