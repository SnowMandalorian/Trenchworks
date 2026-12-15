import type { ManifoldToplevel } from 'manifold-3d'
import { Builder } from '../../src/geometry/buildTile'
import { bounds, type Mesh } from '../../src/foundry/mesh'
import { load } from './geometryCore'
import { FaceTree, predicate } from './intersections'

// Manual pair check. An actual transverse crossing is evidence even where
// neither source defines an interior. Absence of crossings cannot exclude
// containment or coincident solids. Use a separately screened volume query.
export function contact(api: ManifoldToplevel, a: Mesh, b: Mesh) {
  const A = bounds(a),
    B = bounds(b)
  const gap = Math.max(...A.low.map((x, i) => Math.max(x - B.high[i], B.low[i] - A.high[i])))
  const epsilon = Math.max(0.000001, ...[...A.mm, ...B.mm].map((v) => v * 1e-7))
  if (gap > 0) return { kind: gap > 1 ? 'separated' : 'gap', gap }
  const positions = new Float32Array(a.positions.length + b.positions.length)
  positions.set(a.positions)
  positions.set(b.positions, a.positions.length)
  const indices = new Uint32Array(a.indices.length + b.indices.length)
  indices.set(a.indices)
  for (let i = 0; i < b.indices.length; i++)
    indices[a.indices.length + i] = b.indices[i] + a.positions.length / 3
  const test = predicate({ positions, indices, groups: [] })
  const first = new FaceTree(a),
    second = new FaceTree(b)
  let touch = false,
    cross = false,
    work = 0
  for (let i = 0; i < first.order.length && !cross; i++) {
    second.query(first.boxes, i * 6, (j) => {
      if (++work > 10_000_000) throw Error('Contact check budget exceeded.')
      const k = j + first.order.length
      if (!touch && test(i, k)) touch = true
      if (gap < 0 && test(i, k, true)) cross = true
    })
  }
  if (cross) return { kind: 'crossing' }
  if (gap === 0) return { kind: touch ? 'contact' : 'separated' }
  const builder = new Builder(api)
  try {
    const left = load(builder, a, true),
      right = load(builder, b, true)
    const common = builder.keep(left.intersect(right))
    const volume = common.volume()
    if (common.status() !== 'NoError' || !Number.isFinite(volume) || volume < 0) return { kind: 'uncertain' }
    if (volume > Math.max(1e-9, epsilon ** 3)) return { kind: 'penetration', volume }
    if (!common.isEmpty() || volume !== 0) return { kind: 'uncertain' }
    return { kind: touch ? 'contact' : 'separated' }
  } catch {
    return { kind: 'uncertain' }
  } finally {
    builder.release()
  }
}
