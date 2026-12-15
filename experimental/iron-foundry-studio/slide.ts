import { orient2d } from 'robust-predicates'
import type { Mesh } from '../../src/foundry/mesh'
import { FaceTree } from './intersections'
import { intersectionArea } from './straightFace'
import type { Piece } from './terrain'

type V = Piece['position']
type XY = [number, number]
export type Direction = '+X' | '-X' | '+Y' | '-Y' | '+Z' | '-Z'
export const directions: Direction[] = ['-X', '+X', '-Y', '+Y', '-Z', '+Z']
export const axisOf = (d: Direction) => 'XYZ'.indexOf(d[1])
const sign = (d: Direction) => (d[0] === '+' ? 1 : -1)

// Project both originals into the same right prism. The third coordinate
// increases along the requested travel direction. Never round to Float32
// after applying a pose (some imported local origins are metres away).
function project(mesh: Mesh, p: Piece, d: Direction) {
  const angle = p.rotation % 360
  const c = Math.abs(angle % 180) === 90 ? 0 : Math.cos((angle * Math.PI) / 180)
  const s = angle % 180 === 0 ? 0 : Math.sin((angle * Math.PI) / 180)
  const k = axisOf(d),
    direction = sign(d)
  const positions = new Float64Array(mesh.positions.length)
  const v: V = [0, 0, 0]
  const src = mesh.positions
  if (!mesh.indices.length || k < 0) throw Error('Missing surface or direction.')
  for (let i = 0; i < src.length; i += 3) {
    const x = src[i] * (p.mirror ? -p.scale : p.scale),
      y = src[i + 1] * p.scale
    v[0] = p.position[0] + (c * x - s * y)
    v[1] = p.position[1] + (s * x + c * y)
    v[2] = p.position[2] + src[i + 2] * p.scale
    if (!(Math.max(Math.abs(v[0]), Math.abs(v[1]), Math.abs(v[2])) <= 1e6))
      throw Error('Move the pieces closer to the table origin.')
    positions[i] = v[(k + 1) % 3]
    positions[i + 1] = v[(k + 2) % 3]
    positions[i + 2] = direction * v[k]
  }
  return { positions, indices: mesh.indices }
}

const orient = (a: V, b: V, c: V) => orient2d(a[0], a[1], b[0], b[1], c[0], c[1])
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const triangle = (): V[] => [
  [0, 0, 0],
  [0, 0, 0],
  [0, 0, 0],
]
function read(t: V[], mesh: ReturnType<typeof project>, i: number) {
  for (let j = 0; j < 3; j++) {
    const k = 3 * mesh.indices[i * 3 + j]
    for (let h = 0; h < 3; h++) t[j][h] = mesh.positions[k + h]
  }
}
function patch(t: V[]) {
  const points = t.map(([x, y]): XY => [x, y])
  return orient(t[0], t[1], t[2]) > 0 ? points.reverse() : points
}

// At each projected point, compare the frontmost moving depth with the
// nearest fixed depth. The difference is affine on each triangle pair.
// Its minimum occurs at an enclosed vertex or a projected edge crossing.
// Parallel-to-travel triangles project to segments or points. Keep them:
// the endpoint tests below include coincident edges and zero-length edges.
export function firstContact(
  moving: Mesh,
  p: Piece,
  fixed: Mesh,
  q: Piece,
  direction: Direction,
  limit = 8_000_000,
) {
  const A = project(moving, p, direction),
    B = project(fixed, q, direction)
  const tree = new FaceTree(B)
  const a = triangle(),
    b = triangle()
  let distance = Infinity,
    face = false,
    pairs = 0
  const center: V = [0, 0, 0]
  const k = axisOf(direction)
  function sample(x: number, y: number, z: number, w: number) {
    const gap = w - z
    if (!Number.isFinite(gap)) throw Error('Unstable edge. Change the approach direction.')
    if (gap >= distance) return
    if (gap < distance - 1e-8) face = false
    distance = gap
    center[(k + 1) % 3] = x
    center[(k + 2) % 3] = y
    center[k] = w * sign(direction)
  }
  function inside(v: V, t: V[], moving: boolean) {
    const [u, w, r] = t
    const l = orient(w, r, v),
      m = orient(r, u, v),
      n = orient(u, w, v)
    if (Math.min(l, m, n) < 0 && Math.max(l, m, n) > 0) return
    const total = l + m + n
    if (!total) return
    const z = u[2] + (m / total) * (w[2] - u[2]) + (n / total) * (r[2] - u[2])
    sample(v[0], v[1], moving ? v[2] : z, moving ? z : v[2])
  }
  function endpoint(v: V, u: V, w: V, moving: boolean) {
    if (
      v[0] < Math.min(u[0], w[0]) ||
      v[0] > Math.max(u[0], w[0]) ||
      v[1] < Math.min(u[1], w[1]) ||
      v[1] > Math.max(u[1], w[1])
    )
      return
    const h = Math.abs(w[0] - u[0]) > Math.abs(w[1] - u[1]) ? 0 : 1
    const z = w[h] === u[h] ? u[2] : mix(u[2], w[2], (v[h] - u[h]) / (w[h] - u[h]))
    sample(v[0], v[1], moving ? v[2] : z, moving ? z : v[2])
  }
  function edges(u: V, v: V, w: V, r: V) {
    const l = orient(w, r, u),
      m = orient(w, r, v)
    if ((l > 0 && m > 0) || (l < 0 && m < 0)) return
    const n = orient(u, v, w),
      o = orient(u, v, r)
    if ((n > 0 && o > 0) || (n < 0 && o < 0)) return
    if (l === 0) endpoint(u, w, r, true)
    if (m === 0) endpoint(v, w, r, true)
    if (n === 0) endpoint(w, u, v, false)
    if (o === 0) endpoint(r, u, v, false)
    if (l && m && n && o) {
      const t = l / (l - m)
      sample(mix(u[0], v[0], t), mix(u[1], v[1], t), mix(u[2], v[2], t), mix(w[2], r[2], n / (n - o)))
    }
  }
  const box = new Float64Array(6)
  function visit(j: number) {
    if (++pairs > limit) throw Error('Too many close triangles. Try another direction or a smaller section.')
    read(b, B, j)
    for (let i = 0; i < 3; i++) {
      inside(a[i], b, true)
      inside(b[i], a, false)
      for (let h = 0; h < 3; h++) edges(a[i], a[(i + 1) % 3], b[h], b[(h + 1) % 3])
    }
    // A positive-area patch is stronger evidence than touching a single
    // rock. Never add possibly duplicate / overlapping triangles together.
    if (
      !face &&
      Math.abs(b[0][2] - a[0][2] - distance) < 1e-8 &&
      a.every((v) => v[2] === a[0][2]) &&
      b.every((v) => v[2] === b[0][2]) &&
      Math.abs(orient(b[0], b[1], b[2])) > 0 &&
      intersectionArea(patch(a), patch(b)) > 1e-4
    )
      face = true
  }
  const low = [Infinity, Infinity],
    high = [-Infinity, -Infinity]
  for (let i = 0; i < A.indices.length / 3; i++) {
    read(a, A, i)
    for (let h = 0; h < 2; h++) {
      box[h] = Math.min(a[0][h], a[1][h], a[2][h])
      box[h + 3] = Math.max(a[0][h], a[1][h], a[2][h])
      low[h] = Math.min(low[h], box[h])
      high[h] = Math.max(high[h], box[h + 3])
    }
    box[2] = -Infinity
    box[5] = Math.max(a[0][2], a[1][2], a[2][2]) + distance + 1e-8
    tree.query(box, 0, visit)
  }
  // A transverse supporting plane remains separating throughout the
  // translation (e.g. sliding along a floor already on the table).
  let parallel: Direction | undefined
  for (let h = 0; h < 2; h++) {
    const axis = (k + 1 + h) % 3
    if (high[h] <= tree.nodes[h]) parallel = directions[2 * axis + 1]
    else if (low[h] >= tree.nodes[h + 3]) parallel = directions[2 * axis]
  }
  return { distance, center, face, pairs, parallel }
}

export function advanced(p: Piece, d: Direction, mm: number): Piece {
  const position: V = [...p.position]
  position[axisOf(d)] += sign(d) * mm
  return { ...p, position }
}
