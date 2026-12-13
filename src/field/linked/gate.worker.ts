import { inspectStl } from '../../geometry/binaryStl'
import { sha256 } from '@noble/hashes/sha256'
import { bytesToHex } from '@noble/hashes/utils'

self.onmessage = async ({ data: { file, hash } }) => {
  const bytes = await file.arrayBuffer()
  if (bytesToHex(sha256(new Uint8Array(bytes))) !== hash)
    return self.postMessage({ error: 'Download digest mismatch. Retry from the original.' })
  const view = new DataView(bytes)
  const facets = view.getUint32(80, true)
  if (!facets || 84 + facets * 50 !== bytes.byteLength)
    return self.postMessage({ error: 'Incomplete STL.' })
  if (facets > 600000)
    return self.postMessage({
      strict: false,
      reason: 'Above the 600,000-face browser validation budget.',
    })
  try {
    const { steep } = inspectStl(bytes)
    const lo = [Infinity, Infinity, Infinity],
      hi = lo.map(() => -Infinity)
    let bed = false,
      volume = 0
    for (let offset = 96; offset < bytes.byteLength; offset += 50) {
      const v = Array.from({ length: 9 }, (_, i) => view.getFloat32(offset + i * 4, true))
      for (let j = 0; j < 9; j++) {
        lo[j % 3] = Math.min(lo[j % 3], v[j])
        hi[j % 3] = Math.max(hi[j % 3], v[j])
      }
      bed ||= v[2] === 0 && v[5] === 0 && v[8] === 0
      const [a, b, c, d, e, f, g, h, i] = v
      volume += a * (e * i - f * h) + b * (f * g - d * i) + c * (d * h - e * g)
    }
    if (!(volume > 0) || !bed || lo[2] !== 0 || hi.some((x, i) => x - lo[i] > 245))
      throw Error('Check orientation, footprint, Z = 0 and 245 mm envelope.')
    self.postMessage({
      strict: !steep,
      topology: true,
      steep,
      facets,
      lo,
      hi,
      volumeMm3: volume / 6,
      reason: steep
        ? steep + ' faces exceed 45°. Slice with supports and inspect contact.'
        : undefined,
    })
  } catch (e) {
    self.postMessage({ strict: false, reason: String(e) })
  }
}
