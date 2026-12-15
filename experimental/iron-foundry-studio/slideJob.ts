import { bounds, type Mesh } from '../../src/foundry/mesh'
import { advanced, axisOf, directions, firstContact, type Direction } from './slide'
import { envelope, type Piece, type Terrain } from './terrain'

// A fresh check after Undo or reload must use the same precision as the
// preview. The pose is double precision even though source STL vertices
// are floats. Pick a promising axis, then prove ordering on the triangles.
// A negative result means "past first contact", not necessarily penetration.
export function orderedContact(a: Mesh, p: Piece, b: Mesh, q: Piece) {
  const A = envelope(p, { ...bounds(a), ports: [] }),
    B = envelope(q, { ...bounds(b), ports: [] })
  const choices = directions
    .map((d) => {
      const k = axisOf(d)
      const gap = d[0] === '+' ? B[k][0] - A[k][1] : A[k][0] - B[k][1]
      return { d, gap, score: gap / Math.max(1e-8, A[k][1] - A[k][0] + B[k][1] - B[k][0]) }
    })
    .sort((x, y) => y.score - x.score)
  for (const { d, gap } of choices.slice(0, 3)) {
    if (gap > 1e-7) return { kind: 'gap', gap }
    const hit = firstContact(a, p, b, q, d)
    if (hit.distance >= 0)
      return hit.distance <= 1e-7 ? { kind: 'contact', face: hit.face } : { kind: 'separated' }
  }
}
export type Source = { piece: Piece; blob: Blob; name: string }
export type SlideJob = {
  moving: Source
  target: Source
  nearby: Source[]
  direction: Direction
  automatic: boolean
}

// Bounds only shortlist directions and eliminate strict separation. Include
// every neighbour along the ray, even beyond the target's nominal front.
export function approach(p: Piece, a: Terrain, q: Piece, b: Terrain) {
  const A = envelope(p, a),
    B = envelope(q, b)
  return directions.filter((d) => {
    const k = axisOf(d)
    const gap = d[0] === '+' ? B[k][0] - A[k][1] : A[k][0] - B[k][1]
    return gap >= 0 && gap <= 3 && A.every(([lo, hi], j) => j === k || (hi > B[j][0] && lo < B[j][1]))
  })
}
export function inPath(p: Piece, a: Terrain, r: Piece, b: Terrain, d: Direction, target?: number[][]) {
  const A = envelope(p, a),
    B = envelope(r, b)
  // The moving front cannot travel past the far side of its target.
  const k = axisOf(d)
  if (
    target &&
    (d[0] === '+'
      ? B[k][0] > target[k][1] + (A[k][1] - A[k][0]) + 1e-7
      : B[k][1] < target[k][0] - (A[k][1] - A[k][0]) - 1e-7)
  )
    return false
  return A.every(([lo, hi], j) =>
    j === axisOf(d)
      ? d[0] === '+'
        ? lo <= B[j][1] + 1e-7
        : hi >= B[j][0] - 1e-7
      : hi >= B[j][0] - 1e-7 && lo <= B[j][1] + 1e-7,
  )
}

export async function solveSlide(job: SlideJob, load: (source: Source) => Promise<Mesh>) {
  const { moving, target, nearby, direction: d, automatic } = job
  const p = moving.piece,
    q = target.piece
  if (p.group || p.id === q.id || !directions.includes(d))
    throw Error('Select one moving piece and another target.')
  const mesh = await load(moving)
  const targetMesh = await load(target)
  const hit = firstContact(mesh, p, targetMesh, q, d)
  if (!Number.isFinite(hit.distance))
    throw Error('The surfaces miss each other. Line them up across the slide first.')
  if (hit.distance < 0)
    throw Error('Past first contact or facing away. Check for overlap, move apart or reverse direction.')
  if (automatic && (!hit.face || hit.distance > 3))
    throw Error('No close flat match. Choose a slide direction to inspect first contact.')
  // Stop just short of a sloping witness to absorb depth interpolation noise.
  // A flat support patch uses exact constant depth.
  let distance = Math.max(0, hit.distance - (hit.face ? 0 : 1e-8))
  let pose = advanced(p, d, distance)
  // Re-evaluate the actual representable pose. This also catches a
  // translation that lost low bits when added to a large local origin.
  let verified = firstContact(mesh, pose, targetMesh, q, d)
  // A flat translation can round just past its witness (0.4 - 0.3).
  // Retreat once and recheck; never accept even a tiny negative distance.
  if (hit.face && verified.distance < 0 && verified.distance >= -1e-8) {
    distance = Math.max(0, hit.distance - 1e-8)
    pose = advanced(p, d, distance)
    verified = firstContact(mesh, pose, targetMesh, q, d)
  }
  if (!(verified.distance >= 0 && verified.distance <= 1e-7))
    throw Error('Could not confirm final contact. Try another direction.')
  const reverse = directions.find((x) => x !== d && x[1] === d[1])!
  let touching = 0
  for (const r of nearby) {
    const obstacle = await load(r)
    const ahead = firstContact(mesh, p, obstacle, r.piece, d)
    if (ahead.distance >= distance) {
      if (ahead.distance - distance <= 1e-7) touching++
      continue
    }
    if (ahead.parallel) {
      const side = firstContact(mesh, pose, obstacle, r.piece, ahead.parallel)
      if (!(side.distance >= 0)) throw Error('Could not verify the side facing ' + r.name + '.')
      if (side.distance <= 1e-7) touching++
      continue
    }
    // A neighbour behind the moving part is safe if it is already clear
    // and the entire motion increases the clearance.
    if (firstContact(mesh, p, obstacle, r.piece, reverse).distance >= 0) continue
    throw Error('Path blocked or uncertain at ' + r.name + '. Move it aside or choose a different direction.')
  }
  return { pose, center: hit.center, distance, face: hit.face, touching }
}

export type DropJob = { kind: 'drop'; moving: Source; nearby: (Source & { above: boolean })[] }

// A drop settles the entire piece at fixed X/Y. Use the bed as a reference
// plane, not a starting pose to slide through the models: the negative of
// each signed downward distance is the lift required to clear that original.
export async function solveDrop(job: DropJob, load: (source: Source) => Promise<Mesh>) {
  const p = job.moving.piece
  if (p.group || job.nearby.length > 24 || job.nearby.some(q => q.piece.id === p.id))
    throw Error('Could not check these nearby pieces.')
  const mesh = await load(job.moving)
  const floor = -bounds(mesh).low[2] * p.scale
  const bed: Piece = { ...p, position: [p.position[0], p.position[1], floor] }
  const obstacles = []
  let z = floor
  for (const source of job.nearby) {
    const other = await load(source)
    const hit = firstContact(mesh, bed, other, source.piece, '-Z')
    // A transverse separating plane is valid at every height. A model
    // already on this base must stay above it, not lift the base onto itself.
    if (hit.parallel || hit.distance === Infinity) continue
    if (!source.above) z = Math.max(z, floor - hit.distance)
    obstacles.push({ source, other })
  }
  const pose: Piece = { ...p, position: [p.position[0], p.position[1], z] }
  // Recheck the actual double-precision endpoint against every obstacle,
  // including former passengers. A tiny negative gap is still a refusal.
  let contact = false, face = false
  for (const { source, other } of obstacles) {
    const hit = firstContact(mesh, pose, other, source.piece, source.above ? '+Z' : '-Z')
    if (!(hit.distance >= 0)) throw Error('Could not establish clearance at ' + source.name + '.')
    if (!source.above && hit.distance <= 1e-7) {
      contact = true
      face ||= hit.face
    }
  }
  if (z !== floor && !contact) throw Error('Could not confirm first contact.')
  return { z, onTable: z === floor, face }
}
