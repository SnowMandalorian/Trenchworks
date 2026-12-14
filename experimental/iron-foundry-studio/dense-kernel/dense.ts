import { sha256 } from '@noble/hashes/sha256'
import { bytesToHex } from '@noble/hashes/utils'
import type { Mesh, V } from './mesh'

export const DENSE_BYTES = 256 * 1024 ** 2,
  DENSE_FACES = 5_000_000
const BLOCK = 16384
export interface Reference {
  name: string
  size: number
  hash: string
  facets: number
  low: V
  high: V
  degenerate: number
}
// Linked originals keep their existing contract. The standalone editor can
// stream larger sources for inspection, with its own bounded edit budget.
export type DenseLane = 'linked' | 'editor'
export async function preflight(b: Blob, lane: DenseLane = 'linked') {
  if (lane === 'linked' && b.size > DENSE_BYTES) throw Error('Dense preview limit is 256 MiB.')
  if (b.size < 84) throw Error('Expected a binary STL header (84 bytes).')
  const header = new Uint8Array(await b.slice(0, 84).arrayBuffer())
  if (header.length !== 84) throw Error('Truncated STL header.')
  const count = new DataView(header.buffer).getUint32(80, true)
  if (!count || 84 + 50 * count !== b.size)
    throw Error('Invalid binary STL length. Use normal import for ASCII STL or GLB up to 24 MiB.')
  if (lane === 'linked' && count > DENSE_FACES) throw Error('Dense preview limit is 5,000,000 facets.')
  return { header, count }
}
// No per-facet storage. Pass 1 measures and hashes the whole source. Pass 2
// clusters into a fixed grid, with a deterministic reservoir for highly folded surfaces.
export async function scan(
  b: Blob,
  name: string,
  signal: AbortSignal,
  progress: (percent: number) => void,
  lane: DenseLane = 'linked',
) {
  signal.throwIfAborted()
  if (!/\.stl$/i.test(name))
    throw Error('Dense mode accepts binary STL only. GLB is limited to 24 MiB.')
  const { header, count } = await preflight(b, lane),
    hash = sha256.create().update(header)
  const low: V = [Infinity, Infinity, Infinity],
    high: V = [-Infinity, -Infinity, -Infinity]
  let degenerate = 0
  const xyz = new Float64Array(9)
  // Retain one actual face in case every triangle spans less than a grid cell.
  const fallback = new Float32Array(9)
  let largest = 0
  const side = 88,
    cap = 100000,
    ids = new Uint32Array(side ** 3),
    points = new Float32Array(side ** 3 * 3)
  const recent = new Int32Array(65536 * 3).fill(-1)
  const triangles = new Uint32Array(Math.min(cap, count) * 3),
    corners = new Uint32Array(3)
  let vertices = 0,
    faces = 0,
    seed = 71,
    last = -1
  for (let pass = 0; pass < 2; pass++) {
    const span = Math.max(...high.map((v, i) => v - low[i])) || 1
    for (let first = 0; first < count; first += BLOCK) {
      signal.throwIfAborted()
      const start = 84 + 50 * first,
        length = Math.min(BLOCK, count - first) * 50
      const bytes = await b.slice(start, start + length).arrayBuffer()
      signal.throwIfAborted()
      if (bytes.byteLength !== length) throw Error('Truncated facet block.')
      if (!pass) hash.update(new Uint8Array(bytes))
      const data = new DataView(bytes)
      for (let offset = 0; offset < length; offset += 50) {
        for (let j = 0; j < 9; j++) xyz[j] = data.getFloat32(offset + 12 + j * 4, true)
        if (!pass) {
          for (let j = 0; j < 3; j++) {
            if (!Number.isFinite(data.getFloat32(offset + 4 * j, true)))
              throw Error('Non-finite normal at facet ' + (1 + first + offset / 50))
          }
          for (let j = 0; j < 9; j++) {
            const v = xyz[j],
              k = j % 3
            if (!Number.isFinite(v))
              throw Error('Non-finite vertex at facet ' + (1 + first + offset / 50))
            low[k] = Math.min(low[k], v)
            high[k] = Math.max(high[k], v)
          }
          const x = xyz[3] - xyz[0],
            y = xyz[4] - xyz[1],
            z = xyz[5] - xyz[2],
            p = xyz[6] - xyz[0],
            q = xyz[7] - xyz[1],
            r = xyz[8] - xyz[2]
          const area = Math.max(
            Math.abs(y * r - z * q),
            Math.abs(z * p - x * r),
            Math.abs(x * q - y * p),
          )
          if (!area) degenerate++
          else if (area > largest) {
            largest = area
            fallback.set(xyz)
          }
        } else {
          for (let c = 0; c < 3; c++) {
            let cell = 0
            for (let k = 0; k < 3; k++)
              cell = cell * side + Math.round(((xyz[3 * c + k] - low[k]) / span) * (side - 1))
            if (!ids[cell]) {
              for (let k = 0; k < 3; k++) points[vertices * 3 + k] = xyz[c * 3 + k]
              ids[cell] = ++vertices
            }
            corners[c] = ids[cell] - 1
          }
          if (corners[0] === corners[1] || corners[1] === corners[2] || corners[2] === corners[0])
            continue
          // A bounded direct-mapped cache avoids pathological GPU overdraw
          // from repeated coincident facets. Only the display mesh is affected.
          const bucket =
            ((Math.imul(corners[0], 73856093) ^ Math.imul(corners[1], 19349663) ^ corners[2]) &
              65535) *
            3
          if (
            recent[bucket] === corners[0] &&
            recent[bucket + 1] === corners[1] &&
            recent[bucket + 2] === corners[2]
          )
            continue
          recent.set(corners, bucket)
          seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
          const slot = faces < cap ? faces : Math.floor((seed / 4294967296) * (faces + 1))
          faces++
          if (slot < cap) triangles.set(corners, slot * 3)
        }
      }
      const percent = Math.floor(50 * (pass + (first + length / 50) / count))
      if (last !== percent) progress((last = percent))
    }
  }
  signal.throwIfAborted()
  const meta: Reference = {
    name,
    size: b.size,
    hash: bytesToHex(hash.digest()),
    facets: count,
    low,
    high,
    degenerate,
  }
  const preview: Mesh =
    faces === 0 && largest > 0
      ? { positions: fallback, indices: new Uint32Array([0, 1, 2]), groups: [] }
      : {
          positions: points.slice(0, vertices * 3),
          indices: triangles.slice(0, Math.min(faces, cap) * 3),
          groups: [],
        }
  return { meta, preview }
}

export type DenseResult = Awaited<ReturnType<typeof scan>>
export type DenseMessage = { progress: number } | { result: DenseResult } | { error: string }
