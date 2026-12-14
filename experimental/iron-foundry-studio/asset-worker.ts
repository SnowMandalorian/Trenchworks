import type { AssetData, AssetMessage } from './assets'
import { PREVIEW_LIMIT, PreviewCluster } from './previewCluster'

const MAX_BYTES = 256 * 1024 * 1024
const MAX_FACETS = 5_000_000

type Progress = (fraction: number) => void

// Seeded reservoir: stable across retries and independent of source ordering patterns.
// Bounds and validity are always computed before deciding whether to retain a triangle.
class Scan {
  readonly bounds: AssetData['bounds'] = {
    min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity],
  }
  readonly face = new Float32Array(9)
  readonly sample: Float32Array
  triangles = 0
  private random = 0x1af0b4d1

  constructor(capacity: number) {
    this.sample = new Float32Array(Math.min(capacity, PREVIEW_LIMIT) * 9)
  }

  accept() {
    const { min, max } = this.bounds
    for (let i = 0; i < 9; i++) {
      const v = this.face[i]
      if (!Number.isFinite(v)) throw new Error('Non-finite STL vertex.')
      const axis = i % 3
      if (v < min[axis]) min[axis] = v
      if (v > max[axis]) max[axis] = v
    }
    let slot = this.triangles++
    if (this.triangles > MAX_FACETS) throw new Error('STL exceeds 5,000,000 triangles.')
    if (slot >= PREVIEW_LIMIT) {
      this.random = (Math.imul(this.random, 1664525) + 1013904223) >>> 0
      slot = Math.floor(this.random / 4294967296 * this.triangles)
    }
    if (slot < PREVIEW_LIMIT) this.sample.set(this.face, slot * 9)
  }
}

function binary(view: DataView, count: number, progress: Progress) {
  if (count > MAX_FACETS) throw new Error('STL exceeds 5,000,000 triangles.')
  const scan = new Scan(count)
  for (let i = 0, offset = 84; i < count; i++, offset += 50) {
    for (let j = 0; j < 12; j += 4) {
      if (!Number.isFinite(view.getFloat32(offset + j, true))) throw new Error('Non-finite STL normal.')
    }
    for (let j = 0; j < 9; j++) scan.face[j] = view.getFloat32(offset + 12 + j * 4, true)
    scan.accept()
    if ((i & 32767) === 32767) progress((i + 1) / count)
  }
  return scan
}

const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i
function numeric(token: string) {
  if (!decimal.test(token)) throw new Error('Invalid STL number.')
  const n = Math.fround(Number(token))
  if (!Number.isFinite(n)) throw new Error('Non-finite STL number.')
  return n
}

// Parse standard line-oriented ASCII STL (including multiple solids) without
// building a whole-file string or an array of millions of lines.
function ascii(bytes: ArrayBuffer, progress: Progress, cluster?: PreviewCluster) {
  const scan = new Scan(cluster ? 0 : Math.floor(bytes.byteLength / 9))
  let step = 0
  const line = (raw: string) => {
    if (raw.length > 4096 || raw.includes('\0')) throw new Error('Invalid ASCII STL line.')
    const s = raw.trim().toLowerCase()
    if (!s) return
    if (step === 0 && /^solid(?:\s|$)/.test(s)) { step = 1; return }
    if (step === 1 && /^endsolid(?:\s|$)/.test(s)) { step = 0; return }
    const fields = s.split(/\s+/)
    if (step === 1 && fields.length === 5 && fields[0] === 'facet' && fields[1] === 'normal') {
      for (let j = 2; j < 5; j++) numeric(fields[j])
    } else if (step === 2 && /^outer\s+loop$/.test(s)) {
      // Three vertex lines must follow.
    } else if (step >= 3 && step <= 5 && fields.length === 4 && fields[0] === 'vertex') {
      for (let j = 0; j < 3; j++) scan.face[(step - 3) * 3 + j] = numeric(fields[j + 1])
    } else if (step === 6 && s === 'endloop') {
      // Wait until the complete facet closes to count it.
    } else if (step === 7 && s === 'endfacet') {
      if (cluster) cluster.accept(scan.face)
      else scan.accept()
      step = 1
      return
    } else throw new Error('Malformed or truncated ASCII STL.')
    step++
  }
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let partial = ''
  for (let start = 0; start < bytes.byteLength; start += 65536) {
    const end = Math.min(start + 65536, bytes.byteLength)
    const chunk = new Uint8Array(bytes, start, end - start)
    const lines = (partial + decoder.decode(chunk, { stream: end < bytes.byteLength })).split(/[\r\n]/)
    partial = lines.pop()!
    if (partial.length > 4096) throw new Error('ASCII STL line exceeds 4096 characters.')
    for (const item of lines) line(item)
    if (start % 2097152 === 0) progress(end / bytes.byteLength)
  }
  line(partial)
  if (step !== 0) throw new Error('Truncated ASCII STL.')
  return scan
}

export async function scanFile(file: File, progress: Progress): Promise<AssetData> {
  if (file.size > MAX_BYTES) throw new Error('STL exceeds 256 MiB.')
  if (!file.size) throw new Error('Empty STL.')
  const bytes = await file.arrayBuffer()
  if (bytes.byteLength !== file.size) throw new Error('Incomplete STL read.')
  progress(0.12)
  const view = new DataView(bytes)
  const count = bytes.byteLength >= 84 ? view.getUint32(80, true) : -1
  const scanning = (p: number) => progress(0.12 + 0.63 * p)
  let scan: Scan
  // "solid" is also legal in a binary header. Exact record length wins.
  if (count >= 0 && bytes.byteLength === 84 + 50 * count) {
    scan = binary(view, count, scanning)
  } else {
    const head = new TextDecoder().decode(new Uint8Array(bytes, 0, Math.min(bytes.byteLength, 4096)))
    if (!/^\s*solid(?:\s|$)/i.test(head) || head.includes('\0')) {
      throw new Error('Invalid or truncated STL. Check the binary triangle count and file length.')
    }
    scan = ascii(bytes, scanning)
  }
  const { triangles, bounds, sample } = scan
  if (!triangles) throw new Error('STL contains no triangles.')
  progress(0.76)
  if (!crypto.subtle) throw new Error('SHA-256 requires localhost or HTTPS.')
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  const hash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('')
  let preview = sample.length === triangles * 9 || triangles >= PREVIEW_LIMIT
    ? sample : sample.slice(0, triangles * 9)
  if (triangles > PREVIEW_LIMIT) {
    // Replay only validated immutable bytes in the same cancellable worker.
    // Keep the seeded display sample as a fallback for collapsed input.
    const cluster = new PreviewCluster(bounds)
    const advance = (p: number) => progress(.78 + p * .21)
    advance(0)
    if (count >= 0 && bytes.byteLength === 84 + 50 * count) {
      for (let i = 0, offset = 96; i < count; i++, offset += 50) {
        for (let j = 0; j < 9; j++) scan.face[j] = view.getFloat32(offset + 4 * j, true)
        cluster.accept(scan.face)
        if ((i & 32767) === 32767) advance((i + 1) / count)
      }
    } else ascii(bytes, advance, cluster)
    preview = cluster.finish() ?? preview
  }
  return { name: file.name, hash, bytes, preview, triangles, bounds }
}

// Node can exercise the same parser without installing browser globals.
if (typeof self !== 'undefined' && typeof document === 'undefined') {
  const send = (message: AssetMessage, transfer: Transferable[] = []) => self.postMessage(message, { transfer })
  self.onmessage = async ({ data }: MessageEvent<File>) => {
    try {
      const asset = await scanFile(data, value => send({ kind: 'progress', value }))
      send({ kind: 'done', asset }, [asset.bytes, asset.preview.buffer])
    } catch (error) {
      send({ kind: 'error', message: error instanceof Error ? error.message : 'Could not read STL.' })
    }
  }
}
