import type { Asset } from '../foundry/library'
import type { Scene } from '../foundry/scene'
import type { Mesh, V } from '../foundry/mesh'

export type Item = {
  id: string
  asset: string
  x: number
  y: number
  z: number
  angle: number
  scale: number
}
export type Field = {
  format: 'iron-field/1'
  width: number
  height: number
  grid: number
  items: Item[]
}
export const empty = (): Field => ({
  format: 'iron-field/1',
  width: 1200,
  height: 900,
  grid: 10,
  items: [],
})
export const snap = (x: number, pitch: number) => (pitch ? Math.round(x / pitch) * pitch : x)
export type Card = {
  hash: string
  file: string
  title: string
  creator?: string
  terms?: string
  allowed?: boolean
  reason?: string
  licence?: string
  licence_source_url?: string
  licence_verified_at?: string
  licence_notes?: string
  obligations?: string[]
  scaleHint?: string
  parentHash?: string
  category: string
  dense: boolean
  thumb?: boolean
  sourceUrl?: string
  tags: string[]
  mm: V
  size: number
}
export type Preview = Pick<Mesh, 'indices' | 'positions'>
export function validate(f: Field) {
  const ids = new Set<string>()
  if (
    f?.format !== 'iron-field/1' ||
    ![f.width, f.height, f.grid].every(Number.isFinite) ||
    Math.min(f.width, f.height) < 1 ||
    f.grid < 0 ||
    Math.max(f.width, f.height, f.grid) > 20000 ||
    !Array.isArray(f.items) ||
    f.items.length > 2048
  )
    throw Error('Use a board up to 20 m, with at most 2,048 placements.')
  for (const n of f.items) {
    if (
      !n ||
      typeof n.asset !== 'string' ||
      !/^(edit|sha256)-[a-f0-9]{64}$/.test(n.asset) ||
      typeof n.id !== 'string' ||
      !n.id ||
      ids.has(n.id) ||
      ![n.x, n.y, n.z, n.angle, n.scale].every(
        (x) => Number.isFinite(x) && Math.abs(x) <= 100000,
      ) ||
      n.scale <= 0
    )
      throw Error('Invalid field placement.')
    ids.add(n.id)
  }
  return f
}

export function repeat(items: Item[], cols: number, rows: number, dx: number, dy: number) {
  if (
    ![cols, rows].every((n) => Number.isInteger(n) && n >= 1 && n <= 2048) ||
    cols * rows * items.length > 2048 ||
    (cols > 1 && !dx) ||
    (rows > 1 && !dy)
  )
    throw Error('Check the row count and pitch. Use 1–2,048 placements with nonzero spacing.')
  const copies: Item[] = []
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++)
      if (x || y)
        for (const n of items)
          copies.push({ ...n, id: crypto.randomUUID(), x: n.x + dx * x, y: n.y + dy * y })
  return copies
}
export function rotate(items: Item[], degrees: number) {
  const cx = items.reduce((s, n) => s + n.x, 0) / items.length,
    cy = items.reduce((s, n) => s + n.y, 0) / items.length
  const a = (degrees * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a)
  return items.map((n) => ({
    ...n,
    x: cx + (n.x - cx) * c - (n.y - cy) * s,
    y: cy + (n.x - cx) * s + (n.y - cy) * c,
    angle: (n.angle + degrees) % 360,
  }))
}
export function anchor(a: Asset): V {
  const { low, high } = a.report
  return [(low[0] + high[0]) / 2, (low[1] + high[1]) / 2, low[2]]
}
// Pivot is the centre of the native bounding box on the bed, never its file origin.
export function toWorkshop(items: Item[], assets: Map<string, Asset>): Scene {
  let faces = 0
  if (!items.length || items.length > 128) throw Error('Select 1–128 pieces for the workshop.')
  const nodes = items.map((n) => {
    const a = assets.get(n.asset)
    if (!a || a.id !== n.asset) throw Error('Missing ordinary working asset.')
    if ((faces += a.report.triangles) > 450000)
      throw Error('Select a smaller section for the workshop (450k original faces).')
    const pivot = anchor(a)
    const move: V = [n.x - pivot[0], n.y - pivot[1], n.z - pivot[2]]
    return {
      asset: n.asset,
      key: n.id,
      pose: { pivot, move, scale: [n.scale, n.scale, n.scale] as V, degrees: [0, 0, n.angle] as V },
    }
  })
  return { schema: 1, mode: 'free', seed: 42, nodes }
}
export function checkBudget(f: Field, meshes: Map<string, Preview>) {
  let count = 0
  for (const n of validate(f).items) {
    const mesh = meshes.get(n.asset)
    if (!mesh) throw Error('Missing field mesh.')
    if ((count += mesh.indices.length / 3) > 8000000)
      throw Error(
        'Display limit of 8 million preview faces reached. Split this field into sections.',
      )
  }
  return count
}

// Centres lie exactly one pitch apart. Angle offsets let the same gesture
// handle kits whose native run is along Y or faces the opposite direction.
export function line(source: Item, from: number[], to: number[], pitch: number, offset: number) {
  const dx = to[0] - from[0],
    dy = to[1] - from[1],
    distance = Math.hypot(dx, dy)
  if (
    !Number.isFinite(pitch) ||
    pitch <= 0 ||
    !Number.isFinite(distance) ||
    distance / pitch >= 2048
  )
    throw Error('Use positive spacing and a shorter run (2,048 placements maximum).')
  const a = Math.atan2(dy, dx)
  return Array.from({ length: 1 + Math.floor(distance / pitch + 1e-8) }, (_, i) => ({
    ...source,
    id: crypto.randomUUID(),
    angle: (a * 180) / Math.PI + offset,
    x: from[0] + i * pitch * Math.cos(a),
    y: from[1] + i * pitch * Math.sin(a),
  }))
}
