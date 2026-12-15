import type { SavedScene } from './storage'
import { binaryCount } from './geometryContract'
import { audit, auditPlacementSurfaces, readSource } from './geometryTopology'
import { crossings } from './intersections'
import { supportingFaces } from './straightFace'
import { extract, type WallSource } from './placementContact'

export type Piece = SavedScene['pieces'][number]
type V = Piece['position']
type Port = {
  angle: number
  offset: number
  along: number
  floor: number
  width: number
  span: number
  rise: number
  lip: number
  trace: number[]
  base: number
}
export type Terrain = { ports: Port[]; low: V; high: V; wall?: WallSource; straight?: ReturnType<typeof supportingFaces> }
const rad = Math.PI / 180
const wrap = (a: number) => (((a % 360) + 540) % 360) - 180
const median = (a: number[]) => a.sort((x, y) => x - y)[a.length >> 1]
const samples = 256

// Analyse the actual STL, not the display proxy. Binary input uses a replayable
// facet iterator even beyond the solid budget. No full-size adjacency graph.
export async function analyse(bytes: ArrayBuffer): Promise<Terrain> {
  const count = binaryCount(bytes)
  const mesh = count ? null : await readSource(bytes)
  const view = new DataView(bytes)
  const t = new Float64Array(9)
  function scan(fn: () => void) {
    for (let i = 0; i < (count || mesh!.indices.length / 3); i++) {
      for (let j = 0; j < 9; j++)
        t[j] = mesh
          ? mesh.positions[3 * mesh.indices[3 * i + Math.floor(j / 3)] + (j % 3)]
          : view.getFloat32(96 + 50 * i + 4 * j, true)
      fn()
    }
  }
  const low: V = [Infinity, Infinity, Infinity],
    high: V = [-Infinity, -Infinity, -Infinity]
  type Plane = { nx: number; ny: number; h: number; area: number; biggest: number }
  const planes = new Map<string, Plane>()
  scan(() => {
    for (let j = 0; j < 9; j++) {
      low[j % 3] = Math.min(low[j % 3], t[j])
      high[j % 3] = Math.max(high[j % 3], t[j])
    }
    const x = t[3] - t[0],
      y = t[4] - t[1],
      z = t[5] - t[2],
      u = t[6] - t[0],
      v = t[7] - t[1],
      w = t[8] - t[2]
    let nx = y * w - v * z,
      ny = z * u - x * w
    const area = Math.hypot(nx, ny)
    if (area < 1e-6 || Math.abs(x * v - y * u) > 0.002 * area) return
    nx /= area
    ny /= area
    const angle = Math.round((Math.atan2(ny, nx) / rad) * 4)
    const h = nx * t[0] + ny * t[1]
    const key = angle + ',' + Math.round(h * 20)
    let p = planes.get(key)
    if (!p) {
      if (planes.size >= 50000) return
      planes.set(key, (p = { nx, ny, h, area: 0, biggest: 0 }))
    }
    p.area += area / 2
    if (area > p.biggest) Object.assign(p, { nx, ny, h, biggest: area })
  })
  const ports: Port[] = []
  const span = Math.max(high[0] - low[0], high[1] - low[1])
  const eps = Math.max(1e-5, span * 1e-6)
  if (![...low, ...high].every(Number.isFinite)) throw Error('Check the source coordinates.')
  const finalists = [...planes.values()]
    .sort((a, b) => b.area - a.area)
    .filter((p) => p.area > span * (high[2] - low[2]) * 0.015)
    .slice(0, 12)
  for (const { nx, ny, h } of finalists) {
    let start = Infinity,
      end = -Infinity,
      max = -Infinity,
      min = Infinity
    const d = new Float64Array(3),
      s = new Float64Array(3)
    function project() {
      for (let i = 0; i < 3; i++) {
        d[i] = nx * t[3 * i] + ny * t[3 * i + 1]
        s[i] = nx * t[3 * i + 1] - ny * t[3 * i]
      }
      return Math.max(Math.abs(d[0] - h), Math.abs(d[1] - h), Math.abs(d[2] - h)) <= eps
    }
    scan(() => {
      const flat = project()
      max = Math.max(max, d[0], d[1], d[2])
      min = Math.min(min, d[0], d[1], d[2])
      if (flat) {
        start = Math.min(start, s[0], s[1], s[2])
        end = Math.max(end, s[0], s[1], s[2])
      }
    })
    const length = end - start,
      step = length / samples
    if (!(length > span * 0.12)) continue
    const sign = max - h <= h - min ? 1 : -1,
      lip = Math.max(0, sign === 1 ? max - h : h - min)
    if (lip > Math.min(0.12, span * 0.001)) continue
    // Intersect vertical sample lines with projected triangle edges. The
    // highest material at each station gives the open-air seam silhouette.
    const top = new Float64Array(samples).fill(-Infinity),
      bottom = new Float64Array(samples).fill(Infinity)
    scan(() => {
      if (!project()) return
      for (let i = 0; i < 3; i++) {
        const j = (i + 1) % 3
        if (s[i] === s[j]) continue
        const from = Math.max(0, Math.ceil((Math.min(s[i], s[j]) - start) / step - 0.5))
        const to = Math.min(samples - 1, Math.floor((Math.max(s[i], s[j]) - start) / step - 0.5))
        for (let k = from; k <= to; k++) {
          const z =
            t[i * 3 + 2] + ((t[j * 3 + 2] - t[i * 3 + 2]) * (start + (k + 0.5) * step - s[i])) / (s[j] - s[i])
          top[k] = Math.max(top[k], z)
          bottom[k] = Math.min(bottom[k], z)
        }
      }
    })
    const valid = Array.from(top)
      .filter(Number.isFinite)
      .sort((a, b) => a - b)
    if (valid.length < samples * 0.7) continue
    const base = low[2],
      crest = valid[Math.floor(valid.length * 0.8)],
      rise = crest - base
    const cut = base + rise * 0.54
    const firstPort = ports.length
    for (let a = 1; a < samples - 1; a++) {
      if (top[a] >= cut || top[a - 1] < cut) continue
      let b = a
      while (b < samples && top[b] < cut) b++
      const width = (b - a) * step
      if (b === samples || width < length * 0.055 || width > length * 0.85) continue
      const heights = Array.from(top.slice(a, b))
      const floor = median(heights.slice())
      if (
        !(floor > base && rise > 0) ||
        heights.some((z) => !Number.isFinite(z)) ||
        heights.filter((z) => Math.abs(z - floor) < rise * 0.08).length < heights.length * 0.65
      )
        continue
      if (Array.from(bottom.slice(a, b)).some((z) => z > floor - 0.01)) continue
      const trace = Array.from({ length: 17 }, (_, i) => {
        const k = Math.floor((a + b) / 2 + (sign * (i - 8) * (b - a)) / 10)
        return k >= 0 && k < samples && Number.isFinite(top[k]) ? (top[k] - floor) / rise : -1
      })
      if (trace[0] < 0.35 || trace[16] < 0.35) continue
      ports.push({
        angle: Math.atan2(sign * ny, sign * nx) / rad,
        offset: h * sign,
        along: sign * (start + ((a + b) * step) / 2),
        floor,
        width,
        span: length,
        rise,
        lip,
        trace,
        base,
      })
      a = b - 1
    }
    // Refine both sides by intersecting the face triangles with the
    // shoulder-height line. The 256 stations only locate the valley.
    if (ports.length > firstPort) {
      const edges = ports.slice(firstPort).map(() => [-Infinity, Infinity])
      scan(() => {
        if (!project()) return
        for (let k = 0; k < 3; k++) {
          const j = (k + 1) % 3,
            z = t[3 * k + 2],
            w = t[3 * j + 2]
          if (z <= cut === w <= cut) continue
          const x = sign * (s[k] + ((cut - z) * (s[j] - s[k])) / (w - z))
          for (let l = 0; l < edges.length; l++) {
            const center = ports[firstPort + l].along
            if (x < center) edges[l][0] = Math.max(edges[l][0], x)
            else edges[l][1] = Math.min(edges[l][1], x)
          }
        }
      })
      for (let k = edges.length - 1; k >= 0; k--) {
        const [lo, hi] = edges[k],
          p = ports[firstPort + k]
        if (Math.abs(hi - lo - p.width) > step * 2) {
          ports.splice(firstPort + k, 1)
          continue
        }
        p.width = hi - lo
        p.along = (lo + hi) / 2
      }
    }
  }
  // A straight-sided wall is a separate, deliberately bounded case.
  // Never infer it from the display proxy or suppress mismatched trench ports.
  const triangles = count || mesh!.indices.length / 3
  let straight: Terrain['straight']
  if (!ports.length && triangles >= 8 && triangles <= 300_000) {
    const faces = supportingFaces(low, high, fn => scan(() => fn(t)))
    if (faces.length) {
      try {
        // Open sheets aren't mating faces. This bounded topology audit isn't a
        // solid/export qualification: the halfspaces independently prove separation.
        auditPlacementSurfaces(mesh ?? await readSource(bytes))
        straight = faces
      } catch { /* Unverifiable source: stay in manual placement. */ }
    }
  }
  if (!ports.length && triangles >= 8 && triangles <= 256) {
    try {
      const whole = mesh ?? await readSource(bytes)
      const positions = new Float32Array(triangles * 9)
      for (let k = 0; k < whole.indices.length; k++) {
        const j = whole.indices[k] * 3
        positions.set(whole.positions.subarray(j, j + 3), k * 3)
      }
      const wall = { triangles, positions, bounds: { min: low, max: high } }
      if (extract(wall)) {
        audit(whole)
        if (!crossings(whole, 1).length) return { ports, low, high, wall, straight }
      }
    } catch {
      // Unverified geometry is still viewable; no wall contact claim.
    }
  }
  return { ports, low, high, straight }
}

function frame(p: Piece, a: Port) {
  const angle = p.rotation + (p.mirror ? 180 - a.angle : a.angle)
  const nx = angle % 180 === 90 || angle % 180 === -90 ? 0 : Math.cos(angle * rad),
    ny = angle % 180 === 0 ? 0 : Math.sin(angle * rad)
  const d = a.offset * p.scale,
    s = a.along * p.scale * (p.mirror ? -1 : 1)
  return {
    angle,
    nx,
    ny,
    x: p.position[0] + nx * d - ny * s,
    y: p.position[1] + ny * d + nx * s,
    z: p.position[2] + a.floor * p.scale,
  }
}

export type PlacementPreview = Fit | {
  pose: Piece
  target: string
  center: V
  slide: {note: string; point: boolean; face: boolean}
}

export type Fit = {
  slide?: never
  pose: Piece
  score: number
  target: string
  center: V
  angle: number
  width: number
  step: number
  gap: number
  distance: number
  turn: number
  profile: number
  widthDelta: number
}
export function matches(p: Piece, q: Piece, a: Terrain, b: Terrain): Fit[] {
  const list: Fit[] = []
  for (const i of a.ports)
    for (const j of b.ports) {
      const source = frame(p, i),
        dest = frame(q, j)
      const width = i.width * p.scale,
        other = j.width * q.scale
      const ratio = Math.abs(width - other) / Math.max(width, other)
      const height =
        Math.abs(i.rise * p.scale - j.rise * q.scale) / Math.max(i.rise * p.scale, j.rise * q.scale)
      const profile =
        i.trace.reduce((sum, x, k) => sum + Math.abs(x - j.trace[p.mirror === q.mirror ? 16 - k : k]), 0) / 17
      if (ratio > 0.16 || height > 0.32 || profile > 0.24) continue
      const turn = wrap(dest.angle + 180 - source.angle)
      const rotation = p.rotation + turn
      const origin = frame({ ...p, rotation, position: [0, 0, 0] }, i)
      const gap = i.lip * p.scale + j.lip * q.scale
      if (gap > 0.12) continue
      const position: V = [
        dest.x - origin.x + gap * dest.nx,
        dest.y - origin.y + gap * dest.ny,
        dest.z - origin.z,
      ]
      const step = position[2] + i.base * p.scale - (q.position[2] + j.base * q.scale)
      const distance = Math.hypot(...position.map((x, k) => x - p.position[k]))
      const score = distance + Math.abs(turn) * 0.35 + 20 * (ratio + height + profile + gap)
      list.push({
        pose: { ...p, position, rotation },
        center: [dest.x, dest.y, dest.z],
        angle: dest.angle,
        width,
        score,
        target: q.id,
        step,
        gap,
        distance,
        turn,
        profile,
        widthDelta: Math.abs(width - other),
      })
    }
  return list.sort((x, y) => x.score - y.score)
}

// A separating support plane bounds every triangle, including disconnected
// debris, irrespective of winding or interior validity. No containment guess.
export function envelope(p: Piece, a: Terrain) {
  const co = Math.cos(p.rotation * rad),
    si = Math.sin(p.rotation * rad)
  const x = p.mirror ? -p.scale : p.scale
  const row = (i: number, u: number, v: number) => [
    p.position[i] + Math.min(u * a.low[0], u * a.high[0]) + Math.min(v * a.low[1], v * a.high[1]),
    p.position[i] + Math.max(u * a.low[0], u * a.high[0]) + Math.max(v * a.low[1], v * a.high[1]),
  ]
  return [
    row(0, co * x, -si * p.scale),
    row(1, si * x, co * p.scale),
    [p.position[2] + p.scale * a.low[2], p.position[2] + p.scale * a.high[2]],
  ]
}
export function clearance(p: Piece, q: Piece, a: Terrain, b: Terrain) {
  const A = envelope(p, a),
    B = envelope(q, b)
  const gap = Math.max(...A.map(([lo, hi], i) => Math.max(lo - B[i][1], B[i][0] - hi)))
  const eps = Math.max(0.000001, 1e-7 * Math.max(...A.concat(B).map(([l, h]) => h - l)))
  if (gap > eps) return { kind: gap > 1 ? 'separated' : 'gap', gap }
  const fit = matches(p, q, a, b).find((f) => f.distance <= eps && Math.abs(f.turn) < 1e-7)
  if (fit) return { kind: fit.gap > eps ? 'gap' : 'contact', gap: fit.gap }
  return { kind: 'uncertain', gap }
}
