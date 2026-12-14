import * as THREE from 'three'

type XYZ = [number, number, number]
export type PlacementBounds = { min: XYZ; max: XYZ }

const up = new THREE.Vector3(0, 0, 1)
const normalMatrix = new THREE.Matrix3()
const normal = new THREE.Vector3()

/** A visible upward-facing triangle, not the top of an object's bounding box. */
export function supportHit(ray: THREE.Raycaster, pieces: Iterable<THREE.Mesh>, exclude?: THREE.Mesh) {
  const candidates: THREE.Mesh[] = []
  for (const piece of pieces) if (piece !== exclude) {
    piece.updateWorldMatrix(true, false)
    candidates.push(piece)
  }
  return ray.intersectObjects(candidates, false).find(hit => {
    if (!hit.face || !Number.isFinite(hit.point.z) || hit.point.z < 0) return false
    // A mirror around X does not invert the physical Z component of a normal.
    normalMatrix.getNormalMatrix(hit.object.matrixWorld)
    return normal.copy(hit.face.normal).applyNormalMatrix(normalMatrix).dot(up) >= 0.35
  })
}

/** The full source bounds provide the true base, even if its preview missed the bottom. */
export function positionOnSurface(x: number, y: number, z: number, bounds: PlacementBounds): XYZ {
  return [x - (bounds.min[0] + bounds.max[0]) / 2,
    y - (bounds.min[1] + bounds.max[1]) / 2, z - bounds.min[2]]
}

// Avoid jumping a support onto a piece that was already resting on it.
// This is a placement affordance, not a dependency or mesh collision graph.
export function wasRestingOn(candidate: THREE.Box3, previous: THREE.Box3) {
  return Math.abs(candidate.min.z - previous.max.z) <= .02 &&
    candidate.max.x > previous.min.x && candidate.min.x < previous.max.x &&
    candidate.max.y > previous.min.y && candidate.min.y < previous.max.y
}
