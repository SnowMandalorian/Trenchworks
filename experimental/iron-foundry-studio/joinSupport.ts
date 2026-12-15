import type { Manifold } from 'manifold-3d'
import { Matrix4 } from 'three'
import { bounds, type Mesh } from '../../src/foundry/mesh'
import type { GeometryPart } from './geometryContract'

// The same coefficients for the pre-rounding support test and the actual CSG.
export function placementMatrix(part: GeometryPart) {
  const { position: [x, y, z], rotation, scale: s, mirror } = part
  const a = (rotation % 360) * Math.PI / 180
  const c = Math.abs(rotation % 180) === 90 ? 0 : Math.cos(a)
  const t = rotation % 180 === 0 ? 0 : Math.sin(a)
  const sx = mirror ? -s : s
  return new Matrix4().set(
    c * sx, -t * s, 0, x,
    t * sx,  c * s, 0, y,
    0, 0, s, z,
    0, 0, 0, 1,
  )
}

export function sourceBox(source: Mesh, part: GeometryPart) {
  return { ...bounds(source), part, m: placementMatrix(part).elements }
}
export type SourceBox = ReturnType<typeof sourceBox>

// Bound the projection in each operand's own horizontal axes. Never round
// corners to world Float32: that is how a shared turn can invent a sliver.
// Relative to the actual binary64 pose coefficients, each corner dot product
// uses <= 13 elementary operations. Use the standard gamma(n) forward-error
// bound with room for rounding the absolute sums and outward endpoints too.
// This expands only the veto bound; it cannot create a passing overlap.
const u = Number.EPSILON / 2
const gamma = 64 * u / (1 - 64 * u)

function project(box: SourceBox, frame: SourceBox) {
  const { low, high, m } = box, f = frame.m
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]
  function include(i: number, v: number, magnitude: number) {
    const pad = gamma * magnitude
    lo[i] = Math.min(lo[i], v - pad)
    hi[i] = Math.max(hi[i], v + pad)
  }
  // Upright poses: four XY corners plus the two independent Z extremes.
  // The axis vectors need not have unit length; account for area scale below.
  for (const x of [low[0], high[0]]) for (const y of [low[1], high[1]]) {
    const dx = m[0] * x + m[4] * y + (m[12] - f[12])
    const dy = m[1] * x + m[5] * y + (m[13] - f[13])
    const ax = Math.abs(m[0] * x) + Math.abs(m[4] * y) + Math.abs(m[12] - f[12])
    const ay = Math.abs(m[1] * x) + Math.abs(m[5] * y) + Math.abs(m[13] - f[13])
    include(0, f[0] * dx + f[1] * dy, Math.abs(f[0]) * ax + Math.abs(f[1]) * ay)
    include(1, -f[1] * dx + f[0] * dy, Math.abs(f[1]) * ax + Math.abs(f[0]) * ay)
  }
  for (const z of [low[2], high[2]])
    include(2, m[10] * z + (m[14] - f[14]), Math.abs(m[10] * z) + Math.abs(m[14] - f[14]))
  return { lo, hi }
}

function projectedOverlap(a: SourceBox, b: SourceBox) {
  const A = project(a, a), B = project(b, a)
  const areaScale = a.m[0] * a.m[0] + a.m[1] * a.m[1]
  let volume = 1
  for (let i = 0; i < 3; i++)
    volume *= Math.max(0, Math.min(A.hi[i], B.hi[i]) - Math.max(A.lo[i], B.lo[i]))
  // Reserve rounding room for three spans, products, area, division and up to 31 pair additions.
  const bound = volume / areaScale * (1 + gamma)
  return Number.isFinite(bound) ? bound : Infinity
}

export function overlapBound(a: SourceBox, b: SourceBox) {
  return Math.min(projectedOverlap(a, b), projectedOverlap(b, a))
}

// Put B into A's original frame *before* any world-coordinate Float32 cast.
// Common yaws cancel, even across reflections. Preserve exact quarter turns.
export function relativePose(a: SourceBox, b: SourceBox) {
  const m = a.m
  const dx = b.m[12] - m[12], dy = b.m[13] - m[13]
  const norm = m[0] * m[0] + m[1] * m[1]
  const relative = placementMatrix({
    ...b.part,
    rotation: b.part.rotation % 360 - a.part.rotation % 360,
    scale: b.part.scale / a.part.scale,
    position: [
      (m[0] * dx + m[1] * dy) / norm,
      (m[4] * dx + m[5] * dy) / norm,
      (b.m[14] - m[14]) / m[10],
    ],
  }).elements
  if (a.part.mirror) {
    relative[0] *= -1
    relative[4] *= -1
  }
  return relative
}

// Routing bound only, NOT an eligibility threshold. Moving all vertices
// linearly by <= e sweeps <= e times the maximal surface area. Each edge
// changes by <= 2e, so each face can gain <= 2e(D + e) in area by the
// triangle inequality on its cross product, D the world box diagonal.
export function roundingSweep(shape: Manifold, { m, low, high }: SourceBox) {
  const [x, y, z] = low.map((v, i) => Math.max(Math.abs(v), Math.abs(high[i])))
  // One full binary32 spacing at the absolute term sums covers the half-ulp
  // cast and binary64 placement evaluation even when terms nearly cancel.
  const e = 2 ** -23 * Math.hypot(
    Math.abs(m[0]) * x + Math.abs(m[4]) * y + Math.abs(m[12]),
    Math.abs(m[1]) * x + Math.abs(m[5]) * y + Math.abs(m[13]),
    Math.abs(m[10]) * z + Math.abs(m[14]),
  )
  const { min, max } = shape.boundingBox()
  const diagonal = Math.hypot(...max.map((v, i) => v - min[i]))
  return e * (shape.surfaceArea() + 2 * e * shape.numTri() * (diagonal + e))
}

// A reversed origin can leave a nonzero binary64 sliver. Convert the
// source-frame check back to world mm³ for comparison with the *same* floor.
// Pad only outwards for rounding in the determinant and multiplication.
export function worldVolumeBound(volume: number, { m }: SourceBox) {
  return volume * (m[0] * m[0] + m[1] * m[1]) * m[10] * (1 + gamma)
}
