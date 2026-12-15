import { orient2d, orient3d } from 'robust-predicates'
import type { Mesh } from '../../src/foundry/mesh'

// Face boxes and a median-split hierarchy. Keep face numbering stable for
// repair reports. Bounds contain actual vertex extrema, with no rounding bins.
export class FaceTree {
  readonly boxes: Float32Array | Float64Array
  readonly order: Uint32Array
  readonly nodes: number[] = []
  constructor(mesh: Mesh | { positions: Float64Array; indices: Uint32Array }) {
    const { positions: p, indices: f } = mesh
    this.order = Uint32Array.from({ length: f.length / 3 }, (_, i) => i)
    // Directional checks keep world-space coordinates in double precision.
    const Storage = p instanceof Float64Array ? Float64Array : Float32Array
    const b = (this.boxes = new Storage(f.length * 2))
    for (let k = 0; k < f.length; k += 3)
      for (let d = 0; d < 3; d++) {
        const a = p[3 * f[k] + d],
          c = p[3 * f[k + 1] + d],
          e = p[3 * f[k + 2] + d]
        b[2 * k + d] = Math.min(a, c, e)
        b[2 * k + 3 + d] = Math.max(a, c, e)
      }
    this.build(0, this.order.length)
  }
  private build(lo: number, hi: number): number {
    const n = this.nodes,
      i = n.length,
      b = this.boxes,
      o = this.order
    n.push(Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity, lo, hi)
    for (let k = lo; k < hi; k++)
      for (let d = 0; d < 3; d++) {
        n[i + d] = Math.min(n[i + d], b[6 * o[k] + d])
        n[i + 3 + d] = Math.max(n[i + 3 + d], b[6 * o[k] + 3 + d])
      }
    if (hi - lo > 10) {
      let axis = 0
      for (let d = 1; d < 3; d++) if (n[i + 3 + d] - n[i + d] > n[i + 3 + axis] - n[i + axis]) axis = d
      const mid = (lo + hi) >>> 1
      const center = (k: number) => b[6 * k + axis] + b[6 * k + 3 + axis]
      let l = lo,
        r = hi - 1
      while (l < r) {
        let a = l,
          c = r
        const pivot = center(o[(a + c) >>> 1])
        while (a <= c) {
          while (center(o[a]) < pivot) a++
          while (center(o[c]) > pivot) c--
          if (a <= c) {
            const tmp = o[a]
            o[a++] = o[c]
            o[c--] = tmp
          }
        }
        if (mid <= c) r = c
        else if (mid >= a) l = a
        else break
      }
      n[i + 6] = -this.build(lo, mid)
      n[i + 7] = this.build(mid, hi)
    }
    return i
  }
  query(box: ArrayLike<number>, offset: number, visit: (face: number) => void, pad = 0) {
    const n = this.nodes,
      b = this.boxes
    const hits = (p: ArrayLike<number>, j: number) =>
      p[j] <= box[offset + 3] + pad &&
      p[j + 3] >= box[offset] - pad &&
      p[j + 1] <= box[offset + 4] + pad &&
      p[j + 4] >= box[offset + 1] - pad &&
      p[j + 2] <= box[offset + 5] + pad &&
      p[j + 5] >= box[offset + 2] - pad
    const walk = (i: number) => {
      if (!hits(n, i)) return
      if (n[i + 6] < 0) {
        walk(-n[i + 6])
        walk(n[i + 7])
        return
      }
      for (let j = n[i + 6]; j < n[i + 7]; j++) if (hits(b, 6 * this.order[j])) visit(this.order[j])
    }
    walk(0)
  }
}

// An intersection is illegal unless it is exactly the shared simplex.
// Adaptive orientation signs avoid a world-space epsilon for topology.
export function predicate(mesh: Mesh) {
  const p = mesh.positions,
    f = mesh.indices
  const side = (a: number, b: number, c: number, d: number) =>
    orient3d(
      p[a],
      p[a + 1],
      p[a + 2],
      p[b],
      p[b + 1],
      p[b + 2],
      p[c],
      p[c + 1],
      p[c + 2],
      p[d],
      p[d + 1],
      p[d + 2],
    )
  const oneSide = (a: number, b: number, c: number) => (a > 0 && b > 0 && c > 0) || (a < 0 && b < 0 && c < 0)
  const inside = (a: number, b: number, c: number) =>
    (a >= 0 && b >= 0 && c >= 0) || (a <= 0 && b <= 0 && c <= 0)
  function planar(a: number, b: number, c: number, u: number, v: number, w: number) {
    let i = 0,
      j = 1
    const area = (x: number, y: number, z: number) =>
      orient2d(p[x + i], p[x + j], p[y + i], p[y + j], p[z + i], p[z + j])
    if (!area(a, b, c)) {
      j = 2
      if (!area(a, b, c)) i = 1
    }
    if (!area(a, b, c)) throw Error('Zero-area triangle. Try local repair.')
    function point(x: number, l: number, m: number, n: number) {
      return x !== l && x !== m && x !== n && inside(area(l, m, x), area(m, n, x), area(n, l, x))
    }
    function cross(x: number, y: number, l: number, m: number) {
      return area(x, y, l) * area(x, y, m) < 0 && area(l, m, x) * area(l, m, y) < 0
    }
    function edge(x: number, y: number) {
      return cross(x, y, u, v) || cross(x, y, v, w) || cross(x, y, w, u)
    }
    return (
      point(a, u, v, w) ||
      point(b, u, v, w) ||
      point(c, u, v, w) ||
      point(u, a, b, c) ||
      point(v, a, b, c) ||
      point(w, a, b, c) ||
      edge(a, b) ||
      edge(b, c) ||
      edge(c, a)
    )
  }
  function hit(x: number, y: number, s: number, t: number, l: number, m: number, n: number) {
    if ((s > 0 && t > 0) || (s < 0 && t < 0) || x === l || x === m || x === n || y === l || y === m || y === n)
      return false
    // For a coplanar edge, the other four incident edges test its
    // endpoints and crossings. A collinear determinant alone proves nothing.
    return !!(s || t) && inside(side(x, y, l, m), side(x, y, m, n), side(x, y, n, l))
  }
  return (x: number, y: number, strict = false) => {
    const a = 3 * f[x * 3],
      b = 3 * f[x * 3 + 1],
      c = 3 * f[x * 3 + 2],
      u = 3 * f[y * 3],
      v = 3 * f[y * 3 + 1],
      w = 3 * f[y * 3 + 2]
    const sharedU = u === a || u === b || u === c,
      sharedV = v === a || v === b || v === c,
      sharedW = w === a || w === b || w === c
    const su = sharedU ? 0 : side(a, b, c, u),
      sv = sharedV ? 0 : side(a, b, c, v),
      sw = sharedW ? 0 : side(a, b, c, w)
    if (Number(sharedU) + Number(sharedV) + Number(sharedW) >= 2 && (su || sv || sw)) return false
    if (oneSide(su, sv, sw)) return false
    if (!su && !sv && !sw) return !strict && planar(a, b, c, u, v, w)
    const sa = side(u, v, w, a),
      sb = side(u, v, w, b),
      sc = side(u, v, w, c)
    if (
      strict &&
      !(
        Math.min(sa, sb, sc) < 0 &&
        Math.max(sa, sb, sc) > 0 &&
        Math.min(su, sv, sw) < 0 &&
        Math.max(su, sv, sw) > 0
      )
    )
      return false
    return (
      !oneSide(sa, sb, sc) &&
      (hit(a, b, sa, sb, u, v, w) ||
        hit(b, c, sb, sc, u, v, w) ||
        hit(c, a, sc, sa, u, v, w) ||
        hit(u, v, su, sv, a, b, c) ||
        hit(v, w, sv, sw, a, b, c) ||
        hit(w, u, sw, su, a, b, c))
    )
  }
}

export class SurfaceCheckError extends Error {
  constructor(readonly reason: 'crossing' | 'incomplete', message: string) {
    super(message)
  }
}

export function crossings(mesh: Mesh, limit = 10000) {
  const tree = new FaceTree(mesh),
    test = predicate(mesh),
    pairs: number[][] = []
  let work = 0
  for (let i = 0; i < tree.order.length; i++) {
    tree.query(tree.boxes, 6 * i, (j) => {
      if (j <= i) return
      if (++work > 60_000_000)
        throw new SurfaceCheckError('incomplete', 'Surface check incomplete. Too many nearby triangles to verify. Try a smaller section.')
      if (test(i, j)) pairs.push([i, j])
    })
    if (pairs.length >= limit) break
  }
  return pairs
}
