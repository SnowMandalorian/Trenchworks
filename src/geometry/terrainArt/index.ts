/** Opt-in top-surface relief for display and evaluation; unrelated to blast physics. */
import { EDGE_KEEP_OUT_MM, MIN_FEATURE_MM, NOZZLE_SPECS, type NozzleProfile } from '../profile'
import { distanceToRect, mulberry32, smooth } from '../terrain'
import type { Rect } from '../../editor/placement'

export interface ReliefOptions {
  seed: number
  wear: number // 0 = unweathered plane, 1 = strongest relief
  nozzle: NozzleProfile
  halfTileMm: number
  /** Flat untextured surface height, not a previously displaced height. */
  surfaceZMm: number
  reservedLocatorMm?: number
  seats?: readonly Rect[]
}

export function createWeathering(o: ReliefOptions): (x: number, y: number) => number {
  const { halfTileMm: half, surfaceZMm: z, wear, seed, nozzle } = o
  const reserve = o.reservedLocatorMm ?? 0
  if (![half,z,wear,seed,reserve].every(Number.isFinite) || !Number.isInteger(seed) ||
      half <= EDGE_KEEP_OUT_MM || wear < 0 || wear > 1 || reserve < 0 ||
      z < MIN_FEATURE_MM + reserve || !(nozzle === '0.2mm' || nozzle === '0.4mm'))
    throw new RangeError('Invalid relief extent, surface, seed, nozzle, wear or floor reserve')
  const seats = (o.seats ?? []).map(r => {
    if (![r.x0,r.y0,r.x1,r.y1].every(Number.isFinite) || r.x0 > r.x1 || r.y0 > r.y1)
      throw new RangeError('Invalid seat rectangle')
    return {...r}
  })
  const rand = mulberry32(seed), turn = Math.PI * 2, heading = rand() * turn
  const ca = Math.cos(heading), sa = Math.sin(heading), phase = rand()*turn
  const pits = Array.from({length: 7}, () => ({
    x: (2*rand()-1)*(half-5), y:(2*rand()-1)*(half-5), radius:8+5*rand()
  }))
  const stones = pits.flatMap(pit => Array.from({length:4}, () => {
    const a = rand()*turn, r = pit.radius*(0.8+0.5*rand())
    return {x:pit.x+r*Math.cos(a), y:pit.y+r*Math.sin(a), radius:2.4+2*rand()}
  }))
  const profile = NOZZLE_SPECS[nozzle], limit = Math.min(1.5,profile.maxDisplacementMm)
  const down = Math.min(limit,z-MIN_FEATURE_MM-reserve)
  return (x,y) => {
    const border = half-Math.max(Math.abs(x),Math.abs(y))-EDGE_KEEP_OUT_MM
    if (border <= 0 || wear === 0) return 0
    // Intersect smooth height envelopes, rather than multiplying masks: overlapping
    // protected areas never add new slopes. Boundary slope <= 1.5 * limit / 8.
    let envelope = limit*smooth(border/8)
    for (const seat of seats) envelope = Math.min(envelope,limit*smooth(distanceToRect(x,y,seat)/8))
    if (envelope === 0) return 0
    const u=ca*x+sa*y, v=-sa*x+ca*y
    // Wind-scoured flutes meander along a rotated axis. Slope bound < 0.12.
    const flute = 0.42*Math.cos(0.23*v + 0.9*Math.sin(0.085*u+phase))
    // Smooth, broad scoops beside rounded raised fragments; using extremal stamps
    // avoids tall stacks wherever seeded motifs happen to overlap.
    let scoop=0, pebble=0
    for (const p of pits) {
      const t=Math.hypot(x-p.x,y-p.y)/p.radius
      if(t<1) scoop=Math.max(scoop,1.25*(1-smooth(t)))
    }
    for(const s of stones) {
      const t=Math.hypot(x-s.x,y-s.y)/s.radius
      if(t<1) pebble=Math.max(pebble,0.46*(1-smooth(t)))
    }
    // Slope bounds: scoops <= .235 and stones <= .288. Sum < .65 mm/mm;
    // even axis-aligned triangulation of a flat surface stays below 45 degrees.
    return Math.max(-Math.min(down,envelope),Math.min(envelope,(flute-scoop+pebble)*wear))
  }
}
