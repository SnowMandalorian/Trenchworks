// Experimental full-detail jobs only. Do not change production import or preview limits.
export const STUDIO_SOLID_FACES = 1_100_000
const BINARY_LIMIT = STUDIO_SOLID_FACES * 50 + 84 * 32
const ASCII_LIMIT = 24 * 1024 ** 2

export interface GeometryPart {
  bytes: ArrayBuffer
  hash?: string
  position: [number, number, number]
  rotation: number
  scale: number
  mirror: boolean
}

export interface GeometryRequest {
  kind: 'cut' | 'join' | 'crop' | 'flatten' | 'mend' | 'repair' | 'export'
  parts: GeometryPart[]
  z?: number
  keep?: 'above' | 'below'
  maxZ?: number
}

export function binaryCount(bytes: ArrayBuffer) {
  const count = bytes.byteLength >= 84 ? new DataView(bytes).getUint32(80, true) : 0
  return count && bytes.byteLength === 84 + count * 50 ? count : 0
}

export function checkRequest(job: GeometryRequest) {
  if (!job || !['cut', 'crop', 'join', 'flatten', 'mend', 'repair', 'export'].includes(job.kind))
    throw Error('Unsupported geometry operation.')
  if (!Array.isArray(job.parts) || !job.parts.length || job.parts.length > 32)
    throw Error('Choose 1–32 source parts.')
  if (job.kind === 'join' && job.parts.length < 2) throw Error('Choose at least two solids to join.')
  if ((job.kind === 'repair'||job.kind==='mend') && job.parts.length !== 1)
    throw Error('Fix face winding requires one closed shell.')
  if (job.kind !== 'join' && job.kind !== 'export' && job.kind !== 'repair' && job.kind !== 'mend') {
    if (job.parts.length !== 1) throw Error('Select just one solid to trim.')
    if (!Number.isFinite(job.z)) throw Error('Set a finite cutting height Z in mm.')
    if (job.kind === 'crop' && (!Number.isFinite(job.maxZ) || job.maxZ! <= job.z!))
      throw Error('Set the upper crop height above the lower height.')
    if (job.kind === 'cut' && job.keep !== undefined && !['above', 'below'].includes(job.keep))
      throw Error('Choose the side to keep: above or below.')
  }
  let faces = 0, total = 0
  for (const part of job.parts) {
    if (!part || !(part.bytes instanceof ArrayBuffer) || !part.bytes.byteLength)
      throw Error('A full-resolution STL source is required for every part.')
    if (!Array.isArray(part.position) || part.position.length !== 3 ||
        ![...part.position, part.rotation, part.scale].every(Number.isFinite) ||
        part.scale <= 0 || typeof part.mirror !== 'boolean')
      throw Error('Check placement, rotation, mirror and positive uniform scale.')
    const n = binaryCount(part.bytes)
    total += part.bytes.byteLength
    faces += n
    if (faces > STUDIO_SOLID_FACES || total > BINARY_LIMIT)
      throw Error('Studio solid jobs accept up to 1,100,000 total facets (about 52.5 MiB binary). No proxy substituted.')
    if (!n) {
      const prefix = new TextDecoder().decode(new Uint8Array(part.bytes, 0, Math.min(80, part.bytes.byteLength)))
      if (!/^\s*solid\s/i.test(prefix) || part.bytes.byteLength > ASCII_LIMIT)
        throw Error('Check STL length or format. ASCII sources must be under 24 MiB each.')
    }
  }
}

// The UI worker only edits saved, named sources. Recheck after loading from
// storage, before initializing WASM or building any solid. GeometryCore can
// also be used by detached engineering tests which do not persist originals.
export async function verifyPartSourceHashes(parts: GeometryPart[]) {
  for (const { bytes, hash } of parts) {
    if (!hash || !/^[a-f0-9]{64}$/.test(hash)) throw Error('Missing saved original checksum.')
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
    const text = Array.from(digest, n => n.toString(16).padStart(2, '0')).join('')
    if (text !== hash) throw Error('Saved original checksum mismatch.')
  }
}
