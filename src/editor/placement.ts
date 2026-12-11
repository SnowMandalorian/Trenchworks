import {
  EDGE_KEEP_OUT_MM as K, HYBRID_LOCATOR_CLEARANCE_MM,
  FLOOR_MM as B,
  STEP_DEPTH_MM as D,
  STEP_HEIGHT_MM,
  LIBRARY,
  type Anchor,
  type Kind,
  type Prop,
  type PropDefinition,
  type Tile,
  type Zone,
} from '../geometry/profile'
export interface Rect {
  x0: number
  x1: number
  y0: number
  y1: number
}
export interface Wall {
  x: number
  y: number
  length: number
  q: number
}
export const rect = (x0: number, x1: number, y0: number, y1: number): Rect => ({
  x0,
  x1,
  y0,
  y1,
})
export const overlaps = (a: Rect, b: Rect) =>
  a.x0 < b.x1 - 0.001 &&
  a.x1 > b.x0 + 0.001 &&
  a.y0 < b.y1 - 0.001 &&
  a.y1 > b.y0 + 0.001
const inside = (a: Rect, b: Rect) =>
  a.x0 >= b.x0 - 0.001 &&
  a.x1 <= b.x1 + 0.001 &&
  a.y0 >= b.y0 - 0.001 &&
  a.y1 <= b.y1 + 0.001
export function layout(t: Tile) {
  const h = t.size / 2,
    a = t.width / 2,
    end = t.shape === '90° Corner' ? a : h
  const cross = t.shape === 'Four-Way Cross'
  const north = cross || t.shape === '90° Corner' || t.shape === 'T-Junction'
  const floor: Rect[] = [],
    banks: Rect[] = [],
    walls: Wall[] = []
  if (t.shape === 'No Man’s Land') banks.push(rect(-h, h, -h, h))
  else {
    floor.push(rect(-h, end, -a, a))
    if (cross) {
      floor.push(rect(-a, a, -h, -a))
      for (const sign of [-1, 1]) {
        const mid = sign * (h + a) / 2
        banks.push(sign < 0 ? rect(-h, -a, -h, -a) : rect(a, h, -h, -a))
        walls.push({ x: mid, y: -a, length: h-a, q: 0 },
          { x: sign*a, y: -(h+a)/2, length: h-a, q: sign < 0 ? 3 : 1 })
      }
    } else {
      banks.push(rect(-h, h, -h, -a))
      walls.push({ x: (end - h) / 2, y: -a, length: end + h, q: 0 })
    }
    if (north) {
      floor.push(rect(-a, a, a, h))
      banks.push(rect(-h, -a, a, h))
      walls.push(
        { x: (-h - a) / 2, y: a, length: h - a, q: 2 },
        { x: -a, y: (h + a) / 2, length: h - a, q: 3 },
      )
      if (end === a) {
        banks.push(rect(a, h, -a, h))
        walls.push({ x: a, y: (h - a) / 2, length: h + a, q: 1 })
      } else {
        banks.push(rect(a, h, a, h))
        walls.push(
          { x: (h + a) / 2, y: a, length: h - a, q: 2 },
          { x: a, y: (h + a) / 2, length: h - a, q: 1 },
        )
      }
    } else {
      banks.push(rect(-h, h, a, h))
      walls.push({ x: 0, y: a, length: 2 * h, q: 2 })
    }
  }
  const step =
    t.step && floor.length
      ? rect(-h + K, cross ? -a : Math.min(end, h - K), -a, -a + D)
      : null
  return { floor, banks, walls, step }
}
export function footprint(p: Anchor, kind: Kind, d = LIBRARY[kind]): Rect {
  const w = p.q % 2 ? d.depth : d.width,
    h = p.q % 2 ? d.width : d.depth
  return rect(p.x - w / 2, p.x + w / 2, p.y - h / 2, p.y + h / 2)
}
const dirs = [
  [0, 1],
  [-1, 0],
  [0, -1],
  [1, 0],
]
export function zoneHeight(t: Tile, z: Zone) {
  return (
    B + (z === 'BERM_TOP' ? t.height : z === 'FIRING_STEP' ? STEP_HEIGHT_MM : 0)
  )
}
export function valid(t: Tile, kind: Kind, p: Anchor, ignore?: string, def: PropDefinition = LIBRARY[kind]) {
  const l = layout(t),
    raw = footprint(p, kind, def),
    pad=p.zone==='TRENCH_WALL'?0:HYBRID_LOCATOR_CLEARANCE_MM,
    r=rect(raw.x0-pad,raw.x1+pad,raw.y0-pad,raw.y1+pad),
    h = t.size / 2 - K
  if (
    !def.allowedZones.includes(p.zone) ||
    !inside(r, rect(-h, h, -h, h))
  )
    return false
  if (t.props.some((o) => o.id !== ignore && overlaps(r, footprint(o, o.kind))))
    return false
  if (p.zone === 'TRENCH_WALL') {
    if ((kind!=='ladder'&&def.height>t.height) || (l.step && overlaps(l.step, r))) return false
    return l.walls.some((w) => {
      const [nx, ny] = dirs[w.q],
        offset = def.depth / 2 - def.embedDepthMm
      const dx = p.x - w.x - nx * offset,
        dy = p.y - w.y - ny * offset
      return (
        p.q === w.q &&
        Math.abs(dx * nx + dy * ny) < 0.01 &&
        Math.abs(dx * ny - dy * nx) + def.width / 2 <=
          w.length / 2 + 0.001
      )
    })
  }
  if (p.zone === 'FIRING_STEP') return !!l.step && inside(r, l.step)
  if (p.zone === 'TRENCH_FLOOR' && l.step && overlaps(r, l.step)) return false
  const regions = p.zone === 'BERM_TOP' ? l.banks : l.floor
  // The non-overlapping rectangles may jointly support a footprint at a junction.
  const covered = regions.reduce(
    (sum, b) =>
      sum +
      Math.max(0, Math.min(r.x1, b.x1) - Math.max(r.x0, b.x0)) *
        Math.max(0, Math.min(r.y1, b.y1) - Math.max(r.y0, b.y0)),
    0,
  )
  return covered >= (r.x1 - r.x0) * (r.y1 - r.y0) - 0.001
}
export function anchors(t: Tile, kind: Kind, q = 0, def: PropDefinition = LIBRARY[kind]): Anchor[] {
  const out: Anchor[] = [],
    h = t.size / 2,
    l = layout(t)
  const add = (p: Anchor) => {
    if (valid(t, kind, p, undefined, def)) out.push(p)
  }
  for (const zone of def.allowedZones) {
    const z = zoneHeight(t, zone)
    if (zone === 'TRENCH_WALL') {
      for (const w of l.walls) {
        const [nx, ny] = dirs[w.q],
          offset = def.depth / 2 - def.embedDepthMm
        const count = Math.floor((w.length - def.width) / 6)
        for (let i = 0; i <= count; i++) {
          const u = (i - count / 2) * 6
          add({
            x: w.x + nx * offset + ny * u,
            y: w.y + ny * offset - nx * u,
            z,
            q: w.q,
            zone,
          })
        }
      }
    } else
      for (let x = -h + K; x <= h - K; x += 3)
        for (let y = -h + K; y <= h - K; y += 3) add({ x, y, z, q, zone })
  }
  return out
}
export function reconcile(t: Tile): Tile {
  const props: Prop[] = []
  for (const p of t.props) {
    const next = { ...p, z: zoneHeight(t, p.zone) }
    if (valid({ ...t, props }, p.kind, next)) props.push(next)
  }
  return { ...t, props }
}
export function referenceSpot(t: Tile) {
  const l = layout(t),
    h = t.size / 2
  const free = (x: number, y: number) => {
    const r = rect(x - 16, x + 16, y - 16, y + 16)
    return (
      (!l.step || !overlaps(r, l.step)) &&
      !t.props.some((p) => overlaps(r, footprint(p, p.kind))) &&
      (t.shape === 'No Man’s Land' ? l.banks : l.floor).some((b) =>
        inside(r, b),
      )
    )
  }
  for (let radius = 0; radius < h; radius++)
    for (let x = -radius; x <= radius; x++)
      for (const y of [-radius, radius]) {
        if (free(x, y))
          return { x, y, z: t.shape === 'No Man’s Land' ? B + t.height : B }
        if (free(y, x))
          return {
            x: y,
            y: x,
            z: t.shape === 'No Man’s Land' ? B + t.height : B,
          }
      }
  return null
}
