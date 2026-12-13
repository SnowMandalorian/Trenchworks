import type { ManifoldToplevel } from 'manifold-3d'
import { Builder, extract } from '../../geometry/buildTile'
import { binaryStl } from '../../geometry/binaryStl'

// The measured #57 loose-key interface, on a flat display base. Artwork stays separate.
export function foundation(api: ManifoldToplevel, width: number, depth: number) {
  if (
    ![width, depth].every(Number.isFinite) ||
    width < 80 ||
    width > 490 ||
    depth < 60 ||
    depth > 245
  )
    throw Error('Use a display board 80–490 mm wide and 60–245 mm deep.')
  const b = new Builder(api)
  try {
    const slab = b.box(0, 0, 0, width, depth, 4)
    const slot = b.box(width / 2 - 10.2, depth / 2 - 4.2, 2.05, 20.4, 8.4, 3)
    const master = b.cut(slab, [slot])
    const [right, left] = master.splitByPlane([1, 0, 0], width / 2).map((s) => b.keep(s))
    const residual = Math.abs(
      width * depth * 4 - 20.4 * 8.4 * 1.95 - left.volume() - right.volume(),
    )
    if (residual > 0.001) throw Error('Foundation volume mismatch.')
    const key = b.box(0, 0, 0, 20, 8, 1.8)
    return {
      width,
      depth,
      residual,
      parts: [left, b.keep(right.translate([-width / 2, 0, 0])), key].map((s, i) => ({
        name: ['west', 'east', 'loose-key'][i],
        bytes: binaryStl(extract(s, b)),
        origin: [
          [-width / 2, -depth / 2, 0],
          [0, -depth / 2, 0],
          [-10, -4, 2.05],
        ][i],
      })),
    }
  } finally {
    b.release()
  }
}
