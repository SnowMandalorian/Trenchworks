// Only the proposed prop is scaled: occupied footprints and the library stay intact.
import { LIBRARY, type Kind, type Tile, type Zone } from '../geometry/profile'
import { anchors } from './placement'

export function importedPropFit(tile: Tile, kind: Kind): { zone: Zone; suggestedSizeMm: number | null } | null {
  if (!kind.startsWith('import-')) return null
  const def = LIBRARY[kind]
  if (!def || anchors(tile, kind).length) return null
  const longest = Math.max(def.width, def.depth, def.height)
  const candidate = Math.floor(longest * 5 + 1e-7) / 10
  let suggestedSizeMm: number | null = null
  if (candidate >= 0.1 && candidate < longest) {
    const scale = candidate / longest
    const smaller = { ...def, width: def.width * scale, depth: def.depth * scale, height: def.height * scale }
    if (anchors(tile, kind, 0, smaller).length) suggestedSizeMm = candidate
  }
  return { zone: def.allowedZones[0], suggestedSizeMm }
}
