import type { ManifoldToplevel, Vec2 } from 'manifold-3d'
import { preflight, scan, type DenseResult, type Reference } from './dense'
import { audit, SolidTables, EDIT_FACES, BLOCK_FACES, readBlock, tooLarge, type Plane } from './denseSolid'
import type { V } from './mesh'

export type DenseOp = { kind: 'cut'; plane: Plane } | { kind: 'crop'; low: V; high: V }
export type Triangulate = ManifoldToplevel['triangulate']
type Progress = (stage: string, percent: number) => void
export type EditJob = { file: Blob; source: Reference; op: DenseOp }
export type EditResult = Awaited<ReturnType<typeof editDense>>
export type EditMessage = { stage: string; percent: number } | { error: string } | { result: EditResult }
export const note = 'Working copy only. Not a support-free or print-qualified export.'
const awkward = 'This cut meets a flat or pinched edge, or two intersections coincide at STL precision. Move the cut slightly and retry.'
export function viewOnly(meta: Reference) {
  if (meta.degenerate) return 'View only. ' + meta.degenerate.toLocaleString() +
    ' zero-area triangles cannot form a solid. No repair was made.'
  if (meta.facets > EDIT_FACES) return tooLarge
  return ''
}

function float(n: number) {
  if (typeof n !== 'number' || !Number.isFinite(Math.fround(n)))
    throw Error('Use finite millimetre coordinates.')
  return Math.fround(n)
}
export function planesFor(op: DenseOp, source: Reference) {
  if (op.kind === 'cut') {
    const { axis, mm, side } = op.plane
    if (![0, 1, 2].includes(axis) || (side !== 1 && side !== -1)) throw Error('Invalid cut direction.')
    const plane = float(mm)
    if (plane <= source.low[axis] || plane >= source.high[axis])
      throw Error('The plane must fall inside the source bounds at STL precision.')
    return [{ axis, mm: plane, side }]
  }
  if (op.kind !== 'crop' || op.low.length !== 3 || op.high.length !== 3)
    throw Error('Supply all six sides of the crop box.')
  const planes: Plane[] = []
  for (const axis of [0, 1, 2] as const) {
    const low = float(op.low[axis]), high = float(op.high[axis])
    if (!(low < high && low < source.high[axis] && high > source.low[axis]))
      throw Error('The ' + 'XYZ'[axis] + ' range must overlap the source and have a positive width.')
    if (low > source.low[axis]) planes.push({ axis, mm: low, side: 1 })
    if (high < source.high[axis]) planes.push({ axis, mm: high, side: -1 })
  }
  if (!planes.length) throw Error('Move at least one side inside the model to crop it.')
  return planes
}

// Bounded staging; each finished block becomes a Blob. Never construct a
// monolithic ArrayBuffer/string of all triangles on the UI or worker heap.
class StlSink {
  private parts: Blob[] = []
  private block = new Uint8Array(BLOCK_FACES * 50)
  private view = new DataView(this.block.buffer)
  private used = 0
  count = 0
  private flush() {
    if (this.used) this.parts.push(new Blob([this.block.subarray(0, this.used)]))
    this.used = 0
  }
  copy(bytes: Uint8Array, start: number, end: number) {
    this.count += (end - start) / 50
    if (this.count > EDIT_FACES) throw Error(tooLarge)
    while (start < end) {
      if (this.used === this.block.length) this.flush()
      const n = Math.min(this.block.length - this.used, end - start)
      this.block.set(bytes.subarray(start, start + n), this.used)
      this.used += n
      start += n
    }
  }
  triangle(a: V, b: V, c: V, tag = 0) {
    if (++this.count > EDIT_FACES) throw Error(tooLarge)
    if (this.used === this.block.length) this.flush()
    const [x, y, z] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
    const [u, v, w] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]
    const normal = [y * w - z * v, z * u - x * w, x * v - y * u]
    const length = Math.hypot(...normal)
    if (!length || !Number.isFinite(length)) throw Error(awkward)
    for (let j = 0; j < 3; j++) {
      this.view.setFloat32(this.used + 4 * j, normal[j] / length, true)
      this.view.setFloat32(this.used + 12 + 4 * j, a[j], true)
      this.view.setFloat32(this.used + 24 + 4 * j, b[j], true)
      this.view.setFloat32(this.used + 36 + 4 * j, c[j], true)
    }
    this.view.setUint16(this.used + 48, tag, true)
    this.used += 50
  }
  finish() {
    this.flush()
    if (!this.count) throw Error('This edit leaves no geometry. Widen the crop or move the cut.')
    const header = new Uint8Array(84)
    header.set(new TextEncoder().encode('Iron Foundry | full-resolution working copy | mm Z-up | NOT print qualified'))
    new DataView(header.buffer).setUint32(80, this.count, true)
    return new Blob([header, ...this.parts], { type: 'model/stl' })
  }
}

// A contour crosses block boundaries. Keep its directed edges globally, not
// a per-block cap. Opposite existing coplanar boundary edges cancel exactly.
class Rim {
  private points = new Map<string, number>()
  private vertices: V[] = []
  private edges = new Map<number, number>()
  private static radix = 131072
  constructor(private readonly plane: Plane) {}
  private id(point: V) {
    const key = point.join(',')
    const id = this.points.get(key)
    if (id !== undefined) return id
    const n = this.vertices.length
    // Bound JS Map and WASM triangulator scratch, separately from vertex tables.
    if (n >= Rim.radix) throw Error('This plane crosses more than 131,072 distinct boundary points. Choose a less crowded section.')
    this.vertices.push(point)
    this.points.set(key, n)
    return n
  }
  add(polygon: V[]) {
    const { axis, mm } = this.plane
    for (let j = 0; j < polygon.length; j++) {
      const a = polygon[j], b = polygon[(j + 1) % polygon.length]
      if (a[axis] !== mm || b[axis] !== mm) continue
      // The cap must run in the opposite direction to each retained side.
      const from = this.id(b), to = this.id(a)
      if (from === to) throw Error(awkward)
      if (this.edges.delete(to * Rim.radix + from)) continue
      const key = from * Rim.radix + to
      if (this.edges.has(key)) throw Error(awkward)
      this.edges.set(key, to)
    }
  }
  seal(sink: StlSink, triangulate: Triangulate) {
    const { axis, side } = this.plane
    const u = (axis + (side === -1 ? 1 : 2)) % 3, v = (axis + (side === -1 ? 2 : 1)) % 3
    const next = new Map<number, number>()
    for (const [key, to] of this.edges) {
      const from = Math.floor(key / Rim.radix)
      if (next.has(from)) throw Error(awkward)
      next.set(from, to)
    }
    const polygons: Vec2[][] = [], flat: V[] = []
    let expectedArea2 = 0
    for (const start of next.keys()) {
      const loop: Vec2[] = []
      let at = start
      const o = this.vertices[start]
      do {
        const end = next.get(at)
        if (end === undefined) throw Error(awkward)
        const a = this.vertices[at], b = this.vertices[end]
        expectedArea2 += (a[u] - o[u]) * (b[v] - o[v]) - (b[u] - o[u]) * (a[v] - o[v])
        loop.push([a[u], a[v]])
        flat.push(a)
        next.delete(at)
        at = end
      } while (at !== start)
      if (loop.length < 3) throw Error(awkward)
      polygons.push(loop)
    }
    if (!polygons.length) return { loops: 0, capFaces: 0, capMm2: 0 }
    if (!(expectedArea2 > 0)) throw Error(awkward)
    // Only 2D loops enter WASM. All source and retained facets stay outside
    // the solid kernel, which otherwise can merge edges or rewrite detail.
    const faces = triangulate(polygons, 0, false)
    let actualArea2 = 0
    for (const [i, j, k] of faces) {
      const a = flat[i], b = flat[j], c = flat[k]
      const twice = (b[u] - a[u]) * (c[v] - a[v]) - (b[v] - a[v]) * (c[u] - a[u])
      if (!(twice > 0)) throw Error(awkward)
      actualArea2 += twice
      sink.triangle(a, b, c)
    }
    if (Math.abs(expectedArea2 - actualArea2) > expectedArea2 * 1e-7)
      throw Error('Cap area does not match the cut loops. Move the cut slightly and retry.')
    return { loops: polygons.length, capFaces: faces.length, capMm2: actualArea2 / 2 }
  }
}

// Canonical ordering gives each shared edge the very same Float32
// intersection, even though the adjacent triangle walks it backwards.
function cutEdge(a: V, b: V, { axis, mm }: Plane): V {
  const [p, q] = a[axis] < b[axis] ? [a, b] : [b, a]
  const t = (mm - p[axis]) / (q[axis] - p[axis])
  const v = p.map((n, i) => float(n + (q[i] - n) * t)) as V
  v[axis] = mm
  return v
}

async function clip(
  file: Blob, plane: Plane, triangulate: Triangulate, signal: AbortSignal,
  progress: (fraction: number) => void,
) {
  const { count } = await preflight(file, 'editor')
  const { axis, mm, side } = plane, sink = new StlSink(), rim = new Rim(plane)
  let crossing = 0, copied = 0
  for (let first = 0; first < count; first += BLOCK_FACES) {
    const view = await readBlock(file, first, count, signal)
    const bytes = new Uint8Array(view.buffer)
    const point = (i: number): V => [view.getFloat32(i, true),
      view.getFloat32(i + 4, true), view.getFloat32(i + 8, true)]
    let run = 0
    for (let o = 0; o < view.byteLength; o += 50) {
      const d = o + 12 + axis * 4
      const a = side * (view.getFloat32(d, true) - mm),
        b = side * (view.getFloat32(d + 12, true) - mm),
        c = side * (view.getFloat32(d + 24, true) - mm)
      if (a >= 0 && b >= 0 && c >= 0) {
        if (Number(!a) + Number(!b) + Number(!c) >= 2) {
          if (!a && !b && !c) throw Error('Plane coincides with an existing surface. Move it slightly and retry.')
          rim.add([point(o + 12), point(o + 24), point(o + 36)])
        }
        copied++
        continue
      }
      if (run < o) sink.copy(bytes, run, o)
      run = o + 50
      if (a <= 0 && b <= 0 && c <= 0) continue
      crossing++
      const points = [point(o + 12), point(o + 24), point(o + 36)]
      const distances = [a, b, c], kept: V[] = []
      for (let j = 0; j < 3; j++) {
        const k = (j + 1) % 3
        if (distances[j] >= 0) kept.push(points[j])
        if (distances[j] * distances[k] < 0)
          kept.push(cutEdge(points[j], points[k], plane))
      }
      rim.add(kept)
      const tag = view.getUint16(o + 48, true)
      sink.triangle(kept[0], kept[1], kept[2], tag)
      if (kept.length === 4) sink.triangle(kept[0], kept[2], kept[3], tag)
    }
    if (run < bytes.length) sink.copy(bytes, run, bytes.length)
    progress((first + bytes.length / 50) / count)
  }
  signal.throwIfAborted()
  const caps = rim.seal(sink, triangulate)
  if (crossing && !caps.capFaces) throw Error('Intersected the surface but found no cap.')
  return { file: sink.finish(), step: { ...plane, before: count, copied,
    crossing, ...caps, after: sink.count } }
}

export async function editDense(
  { file, source, op }: EditJob, triangulate: Triangulate, signal: AbortSignal, progress: Progress,
) {
  const started = performance.now()
  signal.throwIfAborted()
  const reason = viewOnly(source)
  if (reason) throw Error(reason)
  const planes = planesFor(op, source)
  const { count } = await preflight(file, 'editor')
  if (count !== source.facets || file.size !== source.size)
    throw Error('The source changed. Reopen the original file.')
  const tables = new SolidTables(Math.min(EDIT_FACES, count + Math.max(4096, Math.ceil(count / 25))))
  const fraction = (label: string, begin: number, end: number) => (f: number) =>
    progress(label, Math.floor(begin + (end - begin) * f))
  const input = await audit(file, tables, planes, source.low, false, signal,
    fraction('Checking original edges, shells and SHA-256', 0, 35)).catch((e) => {
      signal.throwIfAborted()
      throw Error('Cannot edit this source as a solid. ' + e.message)
    })
  if (input.hash !== source.hash) throw Error('The original SHA-256 changed. Reopen the source.')
  const checked = performance.now()
  const steps = []
  let model = file
  for (const [i, plane] of planes.entries()) {
    const label = 'Cutting and capping ' + 'XYZ'[plane.axis] + ' · ' + (i + 1) + '/' + planes.length
    const part = await clip(model, plane, triangulate, signal,
      fraction(label, 35 + 20 * i / planes.length, 35 + 20 * (i + 1) / planes.length))
    steps.push(part.step)
    model = part.file
  }
  const clipped = performance.now()
  const facets = steps[steps.length - 1].after
  const readback = facets <= tables.capacity ? tables : new SolidTables(facets)
  const output = await audit(model, readback, planes, source.low, true, signal,
    fraction('Rechecking the exported STL and retained detail', 55, 88)).catch((e) => {
      signal.throwIfAborted()
      throw Error('Edited STL failed its solid check. ' + e.message + ' Move the cut slightly and retry.')
    })
  if (input.retained !== output.retained || input.retainedHash !== output.retainedHash)
    throw Error('A retained source face changed. Export blocked.')
  if (output.volumeMm3 > input.volumeMm3 * (1 + 1e-6))
    throw Error('The edit increased solid volume. Export blocked.')
  const verified = performance.now()
  const name = source.name.replace(/\.stl$/i, '') + '-' + op.kind + '-working.stl'
  const result: DenseResult = await scan(model, name, signal,
    (p) => progress('Preparing the edited preview', 88 + Math.floor(0.12 * p)), 'editor')
  if (result.meta.hash !== output.hash || result.meta.facets !== output.facets || result.meta.degenerate)
    throw Error('Edited STL readback mismatch. Export blocked.')
  const ms = { original: Math.round(checked - started), clipping: Math.round(clipped - checked),
    readback: Math.round(verified - clipped), preview: Math.round(performance.now() - verified),
    total: Math.round(performance.now() - started) }
  const receipt = { version: 1, source: source.name, operation: op, steps, input, output,
    tableBytes: Math.max(tables.bytes, readback.bytes), ms, note }
  return { file: model, result, receipt }
}
