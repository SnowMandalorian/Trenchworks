import { sha256 } from '@noble/hashes/sha256'
import { bytesToHex } from '@noble/hashes/utils'
import { preflight } from './dense'
import type { V } from './mesh'

// 63 bytes per input face, including worst-case separate tetrahedra. This
// bounds the seven topology arrays, NOT total RAM (Blobs, browser, WebGL, etc.).
export const EDIT_TABLE_BYTES = 512 * 1024 ** 2
export const EDIT_FACES = Math.floor((EDIT_TABLE_BYTES - 32) / 63)
export const BLOCK_FACES = 16384
export type Plane = { axis: 0 | 1 | 2; mm: number; side: 1 | -1 }
export const tooLarge = 'View only. The exact edge and vertex checks need more than 512 MiB of work tables. The original is unchanged.'

const next = (corner: number) => (corner % 3 === 2 ? corner - 2 : corner + 1)
function mix(key: number) {
  key = Math.imul(key ^ (key >>> 16), 0x7feb352d)
  key = Math.imul(key ^ (key >>> 15), 0x846ca68b)
  return (key ^ (key >>> 16)) >>> 0
}
const normZero = (bits: number) => (bits === 0x80000000 ? 0 : bits)

// Paired directed edges + a single closed fan per vertex. No epsilon welding,
// snapping, cancellation of duplicate faces or kernel-generated "clean-up".
// Corners carry the next corner around their start vertex. A pinched vertex
// has more than one fan even if every edge has exactly two incident faces.
export class SolidTables {
  private readonly coords: Uint32Array
  private readonly slots: Uint32Array
  private readonly triangles: Uint32Array
  private readonly edges: Int32Array
  private readonly fans: Int32Array
  private readonly parents: Int32Array
  private readonly volumes: Float64Array
  private vertices = 0
  private pending = 0
  private numFaces = 0
  readonly bytes: number

  constructor(readonly capacity: number) {
    if (!Number.isSafeInteger(capacity) || capacity <= 0 || capacity > EDIT_FACES)
      throw Error(tooLarge)
    this.coords = new Uint32Array(3 * capacity)
    this.slots = new Uint32Array(Math.ceil(capacity * 1.5) + 1)
    this.triangles = new Uint32Array(3 * capacity)
    this.edges = new Int32Array(Math.ceil(capacity * 2.25) + 1)
    this.fans = new Int32Array(3 * capacity)
    this.parents = new Int32Array(capacity)
    this.volumes = new Float64Array(capacity)
    this.bytes = [this.coords, this.slots, this.triangles, this.edges, this.fans, this.parents,
      this.volumes].reduce((n, a) => n + a.byteLength, 0)
  }
  clear() {
    this.vertices = this.pending = this.numFaces = 0
    this.slots.fill(0)
    this.edges.fill(0)
  }
  private vertex(view: DataView, offset: number) {
    const a = normZero(view.getUint32(offset, true)),
      b = normZero(view.getUint32(offset + 4, true)),
      c = normZero(view.getUint32(offset + 8, true))
    let i = mix(Math.imul(a, 73856093) ^ Math.imul(b, 19349663) ^ c) % this.slots.length
    for (let probes = 0; probes < 1024; probes++) {
      const index = this.slots[i] - 1
      if (index === -1) {
        // A closed triangulated two-manifold with at least four faces per
        // component cannot have more distinct vertices than triangles.
        if (this.vertices === this.capacity) throw Error('Too many disconnected or open vertices.')
        const n = this.vertices++
        this.coords[n * 3] = a
        this.coords[n * 3 + 1] = b
        this.coords[n * 3 + 2] = c
        this.parents[n] = -1
        this.volumes[n] = 0
        this.slots[i] = n + 1
        return n
      }
      if (this.coords[3 * index] === a && this.coords[3 * index + 1] === b &&
        this.coords[3 * index + 2] === c) return index
      if (++i === this.slots.length) i = 0
    }
    throw Error('Vertex indexing exceeded the bounded collision budget.')
  }
  private edge(u: number, v: number, corner: number) {
    let i = mix(Math.imul(Math.min(u, v), 0x9e3779b1) ^ Math.max(u, v)) % this.edges.length
    for (let probes = 0; probes < 1024; probes++) {
      const tag = this.edges[i]
      if (!tag) {
        this.edges[i] = corner + 1
        this.pending++
        return
      }
      const other = Math.abs(tag) - 1, end = next(other)
      const p = this.triangles[other], q = this.triangles[end]
      if ((p === u && q === v) || (q === u && p === v)) {
        if (tag < 0) throw Error('More than two faces share an edge at face ' + this.numFaces + '.')
        if (p === u) throw Error('Two faces wind the same way along an edge at face ' + this.numFaces + '.')
        this.edges[i] = -tag
        this.pending--
        this.fans[corner] = end
        this.fans[other] = next(corner)
        return
      }
      if (++i === this.edges.length) i = 0
    }
    throw Error('Edge indexing exceeded its budget. Check for open or disconnected surfaces.')
  }
  private root(a: number) {
    while (this.parents[a] >= 0) {
      const parent = this.parents[a]
      if (this.parents[parent] >= 0) this.parents[a] = this.parents[parent]
      a = parent
    }
    return a
  }
  private join(a: number, b: number) {
    a = this.root(a)
    b = this.root(b)
    if (a === b) return a
    if (this.parents[a] > this.parents[b]) {
      const temp = a
      a = b
      b = temp
    }
    this.parents[a] += this.parents[b]
    this.parents[b] = a
    this.volumes[a] += this.volumes[b]
    return a
  }
  face(view: DataView, offset: number, v: Float64Array, origin: V) {
    const start = 3 * this.numFaces++
    const x = v[3] - v[0], y = v[4] - v[1], z = v[5] - v[2]
    const a = v[6] - v[0], b = v[7] - v[1], c = v[8] - v[2]
    const nx = y * c - z * b, ny = z * a - x * c, nz = x * b - y * a
    if (!(nx || ny || nz)) throw Error('Zero-area triangle at face ' + this.numFaces + '.')
    const i = this.vertex(view, offset + 12)
    const j = this.vertex(view, offset + 24)
    const k = this.vertex(view, offset + 36)
    this.triangles[start] = i
    this.triangles[start + 1] = j
    this.triangles[start + 2] = k
    this.edge(i, j, start)
    this.edge(j, k, start + 1)
    this.edge(k, i, start + 2)
    const root = this.join(this.join(i, j), k)
    this.volumes[root] += (v[0] - origin[0]) * nx + (v[1] - origin[1]) * ny + (v[2] - origin[2]) * nz
  }
  // A reversed shell is not automatically a defect: an enclosed void has
  // inward normals. Test *every* vertex on an inward shell against the winding
  // of the other shells. Reuse dead hash/fan storage for the projected sweep.
  // This is a containment check; not a general triangle-intersection proof.
  private checkVoids() {
    const p = new Float32Array(this.coords.buffer), order = this.fans
    const y = (i: number) => p[3 * i + 1] - p[3 * i] / 32
    const z = (i: number) => p[3 * i + 2] - p[3 * i] / 128
    let count = 0
    const winding = new Int32Array(this.slots.buffer)
    winding.fill(0)
    for (let i = 0; i < this.vertices; i++)
      if (this.volumes[this.root(i)] < 0) order[count++] = i
    order.subarray(0, count).sort((a, b) => y(a) - y(b))
    const min = y(order[0]), max = y(order[count - 1])
    let remaining = 64 * 1024 ** 2
    for (let n = 0; n < 3 * this.numFaces; n += 3) {
      const i = this.triangles[n], j = this.triangles[n + 1], k = this.triangles[n + 2]
      const a = y(i), b = y(j), c = y(k), low = Math.min(a, b, c), high = Math.max(a, b, c)
      if (high < min || low > max) continue
      const d = z(i), e = z(j), f = z(k)
      const sign = Math.sign((b - a) * (f - d) - (c - a) * (e - d))
      if (!sign) continue
      let l = 0, r = count
      while (l < r) {
        const middle = (l + r) >>> 1
        if (y(order[middle]) < low) l = middle + 1
        else r = middle
      }
      const shell = this.root(i)
      for (; l < count && y(order[l]) <= high; l++) {
        if (--remaining < 0) throw Error('Too many possible cavity intersections to verify safely.')
        const v = order[l]
        const u = y(v), w = z(v)
        if (w < Math.min(d, e, f) || w > Math.max(d, e, f) || this.root(v) === shell) continue
        const ca = sign * ((b - u) * (f - w) - (c - u) * (e - w))
        const cb = sign * ((c - u) * (d - w) - (a - u) * (f - w))
        const cc = sign * ((a - u) * (e - w) - (b - u) * (d - w))
        if (ca < 0 || cb < 0 || cc < 0) continue
        // Half-open projected triangles: a ray on a shared edge counts once.
        if ((!ca && (e !== f ? e * sign > f * sign : b * sign > c * sign)) ||
            (!cb && (f !== d ? f * sign > d * sign : c * sign > a * sign)) ||
            (!cc && (d !== e ? d * sign > e * sign : a * sign > b * sign))) continue
        const x = p[3 * v]
        const hit = ca * (p[3 * i] - x) + cb * (p[3 * j] - x) + cc * (p[3 * k] - x)
        if (hit === 0) throw Error('An inward shell touches another shell.')
        if (hit > 0) winding[v] += sign
      }
    }
    for (let l = 0; l < count; l++)
      if (winding[order[l]] !== 1)
        throw Error('An inward shell is not enclosed by a single outer surface. No normals were flipped.')
  }
  finish() {
    if (this.pending) throw Error(this.pending.toLocaleString() + ' open edges. The surface is not closed.')
    let cycles = 0, shells = 0, volume = 0, voids = 0
    for (let start = 0; start < 3 * this.numFaces; start++) {
      if (this.fans[start] < 0) continue
      cycles++
      let corner = start
      do {
        const n = this.fans[corner]
        if (n < 0 || this.triangles[corner] !== this.triangles[start])
          throw Error('Invalid vertex fan.')
        this.fans[corner] = -1
        corner = n
      } while (corner !== start)
    }
    if (cycles !== this.vertices) throw Error('Separate surfaces touch at a pinched vertex.')
    for (let i = 0; i < this.vertices; i++) {
      if (this.parents[i] >= 0) continue
      shells++
      const v = this.volumes[i] / 6
      if (!Number.isFinite(v) || v === 0) throw Error('A shell has zero or non-finite volume.')
      if (v < 0) voids++
      volume += v
    }
    if (!(volume > 0)) throw Error('No positive solid volume. Check the direction of the faces.')
    if (voids) this.checkVoids()
    return { vertices: this.vertices, shells, voids, volumeMm3: volume }
  }
}

export async function readBlock(file: Blob, first: number, count: number, signal: AbortSignal) {
  signal.throwIfAborted()
  const start = 84 + 50 * first, size = Math.min(BLOCK_FACES, count - first) * 50
  const block = await file.slice(start, start + size).arrayBuffer()
  signal.throwIfAborted()
  if (block.byteLength !== size) throw Error('Truncated triangle data.')
  return new DataView(block)
}

// Digest whole original records, including attribute and normal bytes. Strict
// interior records have no point on a new cap. They must survive in order,
// byte for byte; boundary triangles are instead checked by the solid audit.
export async function audit(
  file: Blob, tables: SolidTables, planes: Plane[], origin: V, output: boolean,
  signal: AbortSignal, progress: (fraction: number) => void,
) {
  const { header, count } = await preflight(file, 'editor')
  if (count > tables.capacity) throw Error(tooLarge)
  tables.clear()
  const complete = sha256.create().update(header), untouched = sha256.create()
  const xyz = new Float64Array(9)
  let retained = 0
  for (let first = 0; first < count; first += BLOCK_FACES) {
    const view = await readBlock(file, first, count, signal)
    const block = new Uint8Array(view.buffer)
    complete.update(block)
    let run = 0
    for (let o = 0; o < view.byteLength; o += 50) {
      for (let i = 0; i < 3; i++)
        if (!Number.isFinite(view.getFloat32(o + i * 4, true))) throw Error('Non-finite normal.')
      for (let i = 0; i < 9; i++) {
        const x = view.getFloat32(o + 12 + i * 4, true)
        if (!Number.isFinite(x)) throw Error('Non-finite coordinate.')
        xyz[i] = x
      }
      tables.face(view, o, xyz, origin)
      let interior = true
      for (let j = 0; j < planes.length; j++) {
        const { axis: d, side, mm } = planes[j]
        const a = (xyz[d] - mm) * side, b = (xyz[d + 3] - mm) * side, c = (xyz[d + 6] - mm) * side
        if (output && (a < 0 || b < 0 || c < 0)) throw Error('A triangle escaped the cut bounds.')
        if (a <= 0 || b <= 0 || c <= 0) interior = false
      }
      if (interior) retained++
      else {
        if (o > run) untouched.update(block.subarray(run, o))
        run = o + 50
      }
    }
    if (run < block.length) untouched.update(block.subarray(run))
    progress((first + view.byteLength / 50) / count)
  }
  signal.throwIfAborted()
  return { ...tables.finish(), facets: count, bytes: file.size, hash: bytesToHex(complete.digest()),
    retained, retainedHash: bytesToHex(untouched.digest()) }
}
