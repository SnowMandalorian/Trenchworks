import { Euler, Matrix4, Quaternion, Vector3 } from 'three'
import type { ManifoldToplevel } from 'manifold-3d'
import { Builder, extract } from '../geometry/buildTile'
import { bounds, inspect, indexMesh, checkVector, type Mesh, type V } from './mesh'

export interface Pose {
  move?: V
  degrees?: V
  scale?: V
  pivot?: V
  normal?: V
}
export type Op =
  | { kind: 'pose'; pose: Pose }
  | { kind: 'bed'; face: string }
  | { kind: 'ground' | 'center' | 'flip' | 'cleanup' }
  | { kind: 'shell'; index: number }
  | { kind: 'cut'; normal: V; offset: number; keep: 'positive' | 'negative' }
  | { kind: 'crop' | 'recess'; low: V; high: V }
  | { kind: 'union' | 'subtract' | 'intersect' }

export function matrix(pose: Pose) {
  const {
    move = [0, 0, 0],
    pivot = [0, 0, 0],
    scale = [1, 1, 1],
    degrees = [0, 0, 0],
    normal = [0, 0, 1],
  } = pose
  for (const p of [move, pivot, scale, degrees, normal]) checkVector(p)
  if (scale.includes(0) || !Math.hypot(...normal))
    throw Error('Scale axes and alignment normal must be nonzero.')
  const e = degrees.map((a) => (a * Math.PI) / 180) as V
  const q = new Quaternion()
    .setFromUnitVectors(new Vector3(0, 0, 1), new Vector3(...normal).normalize())
    .multiply(new Quaternion().setFromEuler(new Euler(...e, 'ZYX')))
  return new Matrix4()
    .compose(new Vector3(...move).add(new Vector3(...pivot)), q, new Vector3(...scale))
    .multiply(new Matrix4().makeTranslation(-pivot[0], -pivot[1], -pivot[2]))
}
function reverse(indices: Uint32Array) {
  for (let i = 0; i < indices.length; i += 3) {
    const j = indices[i + 1]
    indices[i + 1] = indices[i + 2]
    indices[i + 2] = j
  }
}
export function transform(mesh: Mesh, m: Matrix4): Mesh {
  const positions = mesh.positions.slice(),
    indices = mesh.indices.slice(),
    v = new Vector3()
  for (let i = 0; i < positions.length; i += 3)
    v.fromArray(positions, i).applyMatrix4(m).toArray(positions, i)
  if (m.determinant() < 0) reverse(indices)
  const result = { positions, indices, groups: [] }
  bounds(result)
  return result
}
export function ground(mesh: Mesh, center = false) {
  const { low, high } = bounds(mesh)
  return transform(
    mesh,
    new Matrix4().makeTranslation(
      center ? -(high[0] + low[0]) / 2 : 0,
      center ? -(high[1] + low[1]) / 2 : 0,
      -low[2],
    ),
  )
}
export function solid(b: Builder, m: Mesh) {
  const r = inspect(m).report
  if (!r.solid)
    throw Error('Need closed, consistently oriented, positive solids. ' + r.warnings.join(' '))
  const shape = b.keep(
    new b.api.Manifold(new b.api.Mesh({ numProp: 3, vertProperties: m.positions, triVerts: m.indices })),
  )
  if (shape.status() !== 'NoError' || !(shape.volume() > 0))
    throw Error('Manifold rejected this mesh. Check shells and winding.')
  return shape
}
export function apply(api: ManifoldToplevel, m: Mesh, op: Op, tools: Mesh[] = []): Mesh {
  switch (op.kind) {
    case 'pose':
      return transform(m, matrix(op.pose))
    case 'bed': {
      const directions: Record<string, V> = {
        '-X': [0, 1, 0],
        '+X': [0, -1, 0],
        '-Y': [-1, 0, 0],
        '+Y': [1, 0, 0],
        '-Z': [0, 0, 0],
        '+Z': [2, 0, 0],
      }
      // Rotate the chosen outward normal to -Z.
      const rot = directions[op.face]
      if (!rot) throw Error('Select a valid mounting face.')
      return ground(transform(m, matrix({ degrees: rot.map((v) => -90 * v) as V })))
    }
    case 'ground':
    case 'center':
      return ground(m, op.kind === 'center')
    case 'flip': {
      const indices = m.indices.slice()
      reverse(indices)
      return { ...m, indices }
    }
    case 'cleanup':
    case 'shell': {
      const { labels, duplicate, degenerate } = inspect(m),
        drop = new Set([...duplicate, ...degenerate])
      const kept = m.indices.filter((_, j) =>
        op.kind === 'shell' ? labels[Math.floor(j / 3)] === op.index : !drop.has(Math.floor(j / 3)),
      )
      if (!kept.length) throw Error('No faces selected. Shell indices start at zero.')
      return indexMesh(m.positions, kept)
    }
  }
  const b = new Builder(api)
  try {
    const a = solid(b, m)
    function operation() {
      switch (op.kind) {
        case 'cut': {
          const n = new Vector3(...checkVector(op.normal))
          if (!n.length() || !Number.isFinite(op.offset) || !['positive', 'negative'].includes(op.keep))
            throw Error('Choose a valid cutting plane.')
          const sign = op.keep === 'positive' ? 1 : -1
          return b.keep(a.trimByPlane(n.normalize().multiplyScalar(sign).toArray(), op.offset * sign))
        }
        case 'crop':
        case 'recess': {
          const lo = checkVector(op.low),
            size = checkVector(op.high).map((hi, i) => hi - lo[i]) as V
          if (size.some((x) => x <= 0)) throw Error('Set upper crop limits above lower limits.')
          const box = b.box(...lo, ...size)
          return b.keep(op.kind === 'crop' ? a.intersect(box) : a.subtract(box))
        }
        case 'union':
        case 'subtract':
        case 'intersect': {
          if (!tools.length) throw Error('Choose at least one tool mesh.')
          const others = tools.map((t) => solid(b, t))
          if (op.kind === 'union') return b.union([a, ...others])
          if (op.kind === 'subtract') return b.cut(a, others)
          return b.keep(api.Manifold.intersection([a, ...others]))
        }
        default:
          throw Error('Unsupported operation.')
      }
    }
    const result = operation()
    if (result.isEmpty() || result.status() !== 'NoError')
      throw Error('Empty or invalid result. Check cut side and overlap.')
    const out = extract(result, b)
    const mesh = indexMesh(out.positions, out.indices)
    if (!inspect(mesh).report.solid)
      throw Error('Operation failed topology checks. Try moving the cutting plane or tool.')
    return mesh
  } finally {
    b.release()
  }
}
export function compareRepair(before: Mesh, after: Mesh) {
  const original = inspect(before).report,
    repaired = inspect(after).report
  const positions = new Set<string>()
  for (let i = 0; i < before.positions.length; i += 3)
    positions.add(before.positions.subarray(i, i + 3).join(','))
  let moved = false
  for (let i = 0; i < after.positions.length; i += 3)
    if (!positions.has(after.positions.subarray(i, i + 3).join(','))) moved = true
  return {
    original,
    repaired,
    volumeDelta: repaired.volume - original.volume,
    areaDelta: repaired.area - original.area,
    retainedVertexDeviationMm: moved ? null : 0,
  }
}
