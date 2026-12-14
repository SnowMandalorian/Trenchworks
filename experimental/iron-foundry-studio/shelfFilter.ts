import type { ShelfAsset } from './storage'

export const shapes = ['Tall', 'Long', 'Flat', 'Compact'] as const
type Item = Pick<ShelfAsset,'bounds'|'name'|'creator'|'catalog'>

// Axis-aligned extents of all original vertices at import, Z up, not a
// classification of the sculpt or a similarity inference from its preview.
export function shapeOf({ min, max }: Item['bounds']) {
  const [x, y, z] = max.map((v, i) => v - min[i])
  const length = Math.max(x, y)
  if (z > 1.5 * length) return 'Tall'
  if (length > 2 * Math.max(Math.min(x, y), z)) return 'Long'
  if (z < 0.35 * length) return 'Flat'
  return 'Compact'
}

function normalize(s: string) {
  return s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

export function matches(a: Item, query: string, shape: string, localTags: string) {
  if (shape && shapeOf(a.bounds) !== shape) return false
  const c = a.catalog
  const haystack = normalize([a.name, a.creator, c?.title, c?.category,
    ...(c?.tags ?? []), ...(c?.collections ?? []), localTags].join(' '))
  return normalize(query).split(' ').every(word => haystack.includes(word))
}
