import { members } from './assembly'
import type { AssetData } from './assets'
import { envelope, type Piece } from './terrain'

type BoundsIndex = ReadonlyMap<string, Pick<AssetData, 'bounds'>>
type Box = ReturnType<typeof envelope>
export type Seating = {
  base: number
  size: number[]
  approximate: boolean
  grouped: boolean
  action: 'resting' | 'obstructed' | 'drop' | 'lift'
  target?: Piece['position']
}

// Studio uses Z-up, yaw only and uniform scale. Use every source vertex's
// bounds, never sampled preview vertices. Rotation can overestimate X/Y,
// but it does not change the exact bottom. This is not mesh qualification.
function box(piece: Piece, assets: BoundsIndex) {
  const b = assets.get(piece.hash)?.bounds
  if (!b || !(piece.scale > 0)) return
  const result = envelope(piece, { low: b.min, high: b.max, ports: [] })
  if (result.every(([lo, hi]) => hi >= lo && Number.isFinite(hi - lo))) return result
}

export function seatingFor(selected: Piece, pieces: Piece[], assets: BoundsIndex): Seating | undefined {
  const span: Box = [[Infinity, -Infinity], [Infinity, -Infinity], [Infinity, -Infinity]]
  let approximate = false
  for (const piece of pieces) {
    if (!members(selected, piece)) continue
    const bounds = box(piece, assets)
    if (!bounds) return
    if (piece.rotation % 90 !== 0) approximate = true
    bounds.forEach(([lo, hi], i) => {
      span[i][0] = Math.min(span[i][0], lo)
      span[i][1] = Math.max(span[i][1], hi)
    })
  }
  const size = span.map(([lo, hi]) => hi - lo)
  if (!size.every(Number.isFinite)) return
  const base = span[2][0]
  const result = { base, size, approximate, grouped: Boolean(selected.group) }
  if (Math.abs(base) < 0.001) return { ...result, action: 'resting' }

  // Conservative swept box: no dropping through another piece, even if
  // the destination is clear. A gap in a group may cause a safe refusal.
  span[2] = [Math.min(0, base), Math.max(size[2], span[2][1])]
  for (const piece of pieces) {
    if (members(selected, piece)) continue
    const other = box(piece, assets)
    if (!other || span.every(([lo, hi], i) =>
      other[i][0] < hi - 1e-7 && other[i][1] > lo + 1e-7
    )) return { ...result, action: 'obstructed' }
  }
  const [x, y, z] = selected.position
  return { ...result, action: base > 0 ? 'drop' : 'lift', target: [x, y, z - base] }
}

const mm = (n: number) => n > 0 && n < 0.01 ? '<0.01' : String(Number(n.toFixed(2)))
export function sizeHint({ size, approximate }: Seating) {
  const axes = ['X','Y','Z'].filter((_, i) => size[i] > 256 + 1e-8)
  const dims = size.map(d => d > 256 + 1e-8 && d < 256.005 ? '>256' : mm(d)).join(' × ') + ' mm'
  const label = approximate ? 'Outer box' : 'Size'
  if (!axes.length) return label + ' ' + dims + (size.some(d => d >= 256 - 1e-8)
    ? ' · At A1 limit. Check margins.' : ' · Within A1 dimensions')
  if (approximate && !axes.includes('Z'))
    return label + ' ' + dims + ' · May exceed A1. Check the actual STL.'
  return label + ' ' + dims + ' · ' + axes.join('/') + ' over 256 mm. Split or resize.'
}

export function baseHint({ grouped, action, base }: Seating) {
  const label = grouped ? 'Group base' : 'Base'
  return action === 'resting' ? label + ' on table'
    : label + ' ' + mm(Math.abs(base)) + ' mm ' + (base > 0 ? 'above' : 'below') + ' table'
}
