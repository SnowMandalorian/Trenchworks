import type { ManifoldToplevel } from 'manifold-3d'
import { Builder, extract } from '../../../src/geometry/buildTile'
import { encodeMesh } from '../../../src/geometry/binaryStl'

// Synthetic closed sphere. Moving only its north pole folds triangles over
// their neighbors without opening an edge or changing face connectivity.
export function sphereFixture(api: ManifoldToplevel, folded: boolean, flip = false, segments = 64) {
  const b = new Builder(api)
  try {
    const mesh = extract(b.keep(api.Manifold.sphere(10, segments)), b)
    const pole = mesh.positions.findIndex((z, i) => i % 3 === 2 && z === 10) - 2
    if (pole < 0) throw Error('Test sphere does not contain the north pole.')
    if (folded) mesh.positions.set([2.5, 0.2, 9.84], pole)
    if (flip) mesh.indices.subarray(1, 3).reverse()
    return encodeMesh(mesh)
  } finally {
    b.release()
  }
}
