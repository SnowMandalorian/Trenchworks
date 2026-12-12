import { validate, type Field, type Item, type Preview } from '../../../src/field/model'
import type { Reference } from '../../../src/foundry/dense'

export type Placement = Item & { mirrorX: boolean; group?: string }
export type Layout = Omit<Field, 'items'> & { items: Placement[] }
export type Catalog = Map<string, Reference>
export type Recipe = {
  version: 1
  sourceSha256: string
  operations: [{ op: 'transform'; matrix: number[] }]
}
export const sourceId = (ref: Reference) => 'sha256-' + ref.hash
export const batchKey = (p: Placement) => (p.mirrorX ? 'reflected:' : '') + p.asset

export function check(f: Layout, refs: Catalog) {
  validate(f)
  for (const p of f.items) {
    const ref = refs.get(p.asset)
    if (!ref || sourceId(ref) !== p.asset)
      throw Error('Missing original. Open its matching binary STL first.')
    if (
      typeof p.mirrorX !== 'boolean' ||
      (p.group !== undefined && (typeof p.group !== 'string' || !p.group))
    )
      throw Error('Invalid mirror or group.')
  }
  return f
}

// Save only canonical layout data. Restore never trusts a stored pivot, path, matrix or blob.
export const save = (f: Layout, refs: Catalog) =>
  JSON.stringify({ format: 'colossus-layout/1', units: 'mm', up: 'Z', field: check(f, refs) })
export function restore(s: string, refs: Catalog): Layout {
  const v = JSON.parse(s)
  if (v?.format !== 'colossus-layout/1' || v.units !== 'mm' || v.up !== 'Z')
    throw Error('Unknown scene.')
  const { format, width, height, grid, items } = check(v.field, refs)
  return {
    format,
    width,
    height,
    grid,
    items: items.map(({ id, asset, x, y, z, angle, scale, mirrorX, group }) => ({
      id,
      asset,
      x,
      y,
      z,
      angle,
      scale,
      mirrorX,
      group,
    })),
  }
}

export function expand(f: Layout, selected: string[]) {
  const ids = new Set(selected)
  const groups = new Set(f.items.filter((i) => ids.has(i.id) && i.group).map((i) => i.group))
  return f.items.filter((i) => ids.has(i.id) || (i.group && groups.has(i.group))).map((i) => i.id)
}

function pivot(r: Reference) {
  return [(r.low[0] + r.high[0]) / 2, (r.low[1] + r.high[1]) / 2, r.low[2]]
}

export function previewOf(r: Reference, proxy: Preview, mirror: boolean): Preview {
  const o = pivot(r)
  const positions = proxy.positions.map((v, i) => (v - o[i % 3]) * (mirror && i % 3 === 0 ? -1 : 1))
  const indices = proxy.indices.slice()
  if (mirror)
    for (let j = 0; j < indices.length; j += 3) {
      const b = indices[j + 1]
      indices[j + 1] = indices[j + 2]
      indices[j + 2] = b
    }
  return { positions, indices }
}

// Millimeters, Z up. Column vector; matrix stored in row-major order.
// T(world placement) Rz(yaw) S(signed scale) T(-measured pivot).
export function recipe(p: Placement, r: Reference): Recipe {
  if (p.asset !== sourceId(r)) throw Error('Source identity mismatch.')
  const [x, y, z] = pivot(r)
  const t = (p.angle * Math.PI) / 180,
    k = p.scale,
    s = Math.sin(t) * k,
    c = Math.cos(t) * k
  const m = p.mirrorX ? -1 : 1
  const matrix = [
    m * c,
    -s,
    0,
    p.x - m * c * x + s * y,
    m * s,
    c,
    0,
    p.y - m * s * x - c * y,
    0,
    0,
    k,
    p.z - k * z,
    0,
    0,
    0,
    1,
  ]
  if (!matrix.every(Number.isFinite) || !(k > 0)) throw Error('Invalid pose.')
  return { version: 1, sourceSha256: r.hash, operations: [{ op: 'transform', matrix }] }
}
