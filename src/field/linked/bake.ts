import { sha256 } from '@noble/hashes/sha256'
import { bytesToHex } from '@noble/hashes/utils'
import { preflight, type Reference } from '../../foundry/dense'
import { recipe, type Placement } from './model'

export type Master = { kind: 'original'; meta: Reference; file: Blob }
export type BakeJob = { master: Master; placement: Placement; plate?: boolean }

// Return one *unqualified* transformed mesh only after digest, bounds and facets agree.
// The source is always a re-read binary STL, never a viewport buffer.
export async function bake(
  { master, placement, plate }: BakeJob,
  progress: (pct: number) => void = () => {},
) {
  if (master.kind !== 'original' || !(master.file instanceof Blob))
    throw Error('Original STL required.')
  const { meta, file } = master
  const { header, count } = await preflight(file)
  if (count !== meta.facets || file.size !== meta.size) throw Error('Source size mismatch.')
  const job = recipe(placement, meta)
  const a = job.operations[0].matrix
  const input = sha256.create().update(header)
  const outHead = new Uint8Array(84)
  outHead.set(
    new TextEncoder().encode('Iron Colossus | UNQUALIFIED | full-detail transform | mm Z-up'),
  )
  new DataView(outHead.buffer).setUint32(80, count, true)
  const digest = sha256.create().update(outHead)
  const pieces: BlobPart[] = [outHead]
  const b = new Float32Array(9),
    low = [Infinity, Infinity, Infinity],
    high = [-Infinity, -Infinity, -Infinity]
  const outLow = low.slice(),
    outHigh = high.slice()
  const block = 16384
  for (let first = 0; first < count; first += block) {
    const start = 84 + first * 50,
      size = Math.min(block, count - first) * 50
    const bytes = new Uint8Array(await file.slice(start, start + size).arrayBuffer())
    if (bytes.length !== size) throw Error('Truncated facet block.')
    input.update(bytes)
    const d = new DataView(bytes.buffer)
    for (let j = 0; j < size; j += 50) {
      for (let h = 0; h < 3; h++) {
        if (!Number.isFinite(d.getFloat32(j + h * 4, true))) throw Error('Non-finite input normal.')
        const i = j + 12 + h * 12,
          target = placement.mirrorX && h > 0 ? 3 * (3 - h) : h * 3
        const x = d.getFloat32(i, true),
          y = d.getFloat32(i + 4, true),
          z = d.getFloat32(i + 8, true)
        for (let k = 0; k < 3; k++) {
          const v = k === 0 ? x : k === 1 ? y : z
          low[k] = Math.min(low[k], v)
          high[k] = Math.max(high[k], v)
          const p = k * 4
          b[target + k] = a[p] * x + a[p + 1] * y + a[p + 2] * z + a[p + 3]
          // Plate-only contact normalization, recorded separately from the affine recipe.
          if (plate && k === 2 && Math.abs(b[target+k]) <= 0.00001) b[target+k] = 0
          const o = b[target + k]
          if (!Number.isFinite(o)) throw Error('Non-finite input or transformed coordinate.')
          outLow[k] = Math.min(outLow[k], o)
          outHigh[k] = Math.max(outHigh[k], o)
        }
      }
      const x = b[3] - b[0],
        y = b[4] - b[1],
        z = b[5] - b[2],
        u = b[6] - b[0],
        v = b[7] - b[1],
        w = b[8] - b[2]
      const nx = y * w - z * v,
        ny = z * u - x * w,
        nz = x * v - y * u,
        len = Math.hypot(nx, ny, nz)
      if (!len)
        throw Error('Degenerate input or collapsed output triangle at ' + (first + j / 50 + 1))
      d.setFloat32(j, nx / len, true)
      d.setFloat32(j + 4, ny / len, true)
      d.setFloat32(j + 8, nz / len, true)
      for (let k = 0; k < 9; k++) d.setFloat32(j + 12 + k * 4, b[k], true)
      d.setUint16(j + 48, 0, true)
    }
    digest.update(bytes)
    pieces.push(new Blob([bytes]))
    progress(Math.floor((100 * Math.min(count, first + block)) / count))
  }
  if (bytesToHex(input.digest()) !== job.sourceSha256) throw Error('Original SHA-256 mismatch.')
  if (low.some((v, i) => v !== meta.low[i] || high[i] !== meta.high[i]))
    throw Error('Measured pivot mismatch.')
  return {
    output: new Blob(pieces, { type: 'model/stl' }),
    receipt: {
      recipe: job,
      bedRoundoffMm: plate ? 0.00001 : undefined,
      facets: count,
      low: outLow,
      high: outHigh,
      sha256: bytesToHex(digest.digest()),
      status: 'unqualified',
      merged: false,
    },
  }
}
