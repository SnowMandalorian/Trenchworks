import type { AssetData } from './assets'
import type { SavedScene } from './storage'

type Piece = SavedScene['pieces'][number]
type Bounds = AssetData['bounds']
type XYZ = Piece['position']
export type Axis = 0 | 1 | 2

/** Local dimensions from every source vertex. Rotation does not stretch the model. */
export function dimensions(box: Bounds, scale = 1): XYZ {
  return box.max.map((max, i) => (max - box.min[i]) * scale) as XYZ
}

/** Preserve the bottom centre, including non-origin STLs and mirrored, turned placements.
 * Like geometryCore.place: scale, mirror local X, turn around +Z, then translate.
 * Commit scale AND translation together, never bake a preview into the source. */
export function resizeAtBase(piece: Piece, box: Bounds, scale: number) {
  if (!Number.isFinite(scale) || scale < .01 || scale > 100)
    throw RangeError('Choose a size between 0.01× and 100× the original.')
  const [x, y, z] = piece.position
  const cx = (box.min[0] + box.max[0]) / 2 * (piece.mirror ? -1 : 1)
  const cy = (box.min[1] + box.max[1]) / 2
  const angle = (piece.rotation % 360) * Math.PI / 180
  const c = Math.abs(piece.rotation % 180) === 90 ? 0 : Math.cos(angle)
  const s = piece.rotation % 180 === 0 ? 0 : Math.sin(angle)
  const delta = piece.scale - scale
  const position: XYZ = [
    x + (c * cx - s * cy) * delta,
    y + (s * cx + c * cy) * delta,
    (z + box.min[2] * piece.scale) - box.min[2] * scale,
  ]
  if (!position.every(Number.isFinite)) throw RangeError('This size is outside the supported range.')
  return { scale, position }
}

export function nudgePosition(position: XYZ, axis: Axis, delta: number): XYZ {
  const next: XYZ = [...position]
  next[axis] += delta
  return next
}

/** Existing derivatives carry a recipe, not an editable scale transform. */
export function hasResizedSource(edit: AssetData['edit']) {
  if (!edit || edit.kind === 'mend') return false
  try {
    const transforms = JSON.parse(edit.recipe)?.transforms
    return Array.isArray(transforms) && transforms.some(t => Number.isFinite(t?.scale) && t.scale !== 1)
  } catch { return false }
}
