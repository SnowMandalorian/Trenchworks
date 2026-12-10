// Original tabletop scenery. All dimensions are millimeters in slicer (Z-up) space.
import type { ManifoldToplevel } from 'manifold-3d'
import { Builder, extract } from '../buildTile'
import { binaryStl } from '../binaryStl'

export type ScenicSpec =
  | { kind: 'cable-reel'; diameterMm: number }
  | { kind: 'survey-cairn'; widthMm: number }

export const examples: readonly ScenicSpec[] = [
  { kind: 'cable-reel', diameterMm: 14 },
  { kind: 'survey-cairn', widthMm: 16 },
]

export function scenicMesh(api: ManifoldToplevel, spec: ScenicSpec) {
  const size = spec.kind === 'cable-reel' ? spec.diameterMm : spec.widthMm
  if (!Number.isFinite(size) || size < 12 || size > 20)
    throw new RangeError('Choose a scenic prop width from 12 to 20 mm.')
  const b = new Builder(api)
  try {
    const ring = (z: number, h: number, r0: number, r1: number, n = 32) =>
      b.move(b.keep(api.Manifold.cylinder(h, r0, r1, n)), [0, 0, z])
    let solid
    if (spec.kind === 'cable-reel') {
      const r = size / 2, core = r - 1.4
      // Broad flanges, three windings and a shallow blind axle bore.
      const parts = [ring(0, 1.6, r, r), ring(1.4, 6, core, core)]
      for (const z of [1.6, 3.3, 5.0])
        parts.push(ring(z, .6, core, core+.5), ring(z+.6, .6, core+.5, core))
      parts.push(ring(7, 1.6, core, r), ring(8.6, 1.6, r, r))
      solid = b.cut(b.union(parts), [ring(8, 3, 1.2, 1.2)])
    } else {
      // Unequal, chipped stone courses; every upper footprint sits on the one below.
      const slab = (x: number, y: number, z: number, w: number, d: number, h: number, c: number) => {
        const p = b.prism([[-w/2+c,-d/2],[w/2-c*1.5,-d/2],[w/2,-d/2+c],
          [w/2,d/2-c],[w/2-c,d/2],[-w/2+c*1.7,d/2],[-w/2,d/2-c],[-w/2,-d/2+c]],h)
        return b.move(p,[x,y,z])
      }
      solid = b.union([slab(0,0,0,size,size*.72,2.3,1.6),
        slab(.2,-.1,2,size*.76,size*.52,2.7,1.15),
        slab(-.15,0,4.4,size*.5,size*.33,2.5,.8),
        slab(.15,0,6.6,size*.27,size*.20,2,.55)])
    }
    return extract(b.mark(solid,spec.kind === 'cable-reel' ? 'wood' : 'earth'),b)
  } finally { b.release() }
}
export const scenicStl = (api: ManifoldToplevel, spec: ScenicSpec) => binaryStl(scenicMesh(api,spec))
