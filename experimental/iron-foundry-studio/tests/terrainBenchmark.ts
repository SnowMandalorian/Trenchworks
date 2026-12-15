import { readFileSync } from 'node:fs'
import { analyse, clearance, matches, type Piece } from '../terrain'

const dir = process.env.TERRAIN_DIR
if (!dir) throw Error('Set TERRAIN_DIR to the private STL folder.')
const all: Awaited<ReturnType<typeof analyse>>[] = []
const analysis = []
for (const name of ['01 - Traverse', '02 - Lookout', '03 - Junction', '04 - Dugout']) {
  const bytes = Uint8Array.from(readFileSync(dir + '/' + name + '.stl')).buffer
  const start = performance.now()
  const t = await analyse(bytes)
  analysis.push({
    ms: performance.now() - start,
    faces: (bytes.byteLength - 84) / 50,
    openings: t.ports.length,
  })
  all.push(t)
}
const measurements = []
for (const count of [4, 16, 64, 256]) {
  const pieces: Piece[] = Array.from({ length: count }, (_, k) => ({
    id: String(k),
    hash: String(k % 4),
    position: [160 * (k % 16), 160 * Math.floor(k / 16), 0],
    scale: 1,
    rotation: 0,
    mirror: false,
  }))
  const mover = pieces[3]
  const timings = []
  let scored = 0
  for (let frame = 0; frame < 1050; frame++) {
    const p: Piece = { ...mover, position: [310 + 8 * Math.sin(frame * 0.05), 0, 0] }
    const start = performance.now()
    for (const q of pieces) {
      if (p.id === q.id || clearance(p, q, all[3], all[+q.hash]).gap > 10) continue
      for (const f of matches(p, q, all[3], all[+q.hash])) {
        if (
          !pieces.some(
            (r) =>
              p.id !== r.id && q.id !== r.id && clearance(f.pose, r, all[3], all[+r.hash]).kind === 'uncertain',
          )
        )
          scored++
      }
    }
    if (frame >= 50) timings.push(performance.now() - start)
  }
  timings.sort((a, b) => a - b)
  measurements.push({ count, p50: timings[500], p95: timings[950], p99: timings[990], scored })
}
console.log(
  JSON.stringify({ analysis, measurements, peakRSSMiB: process.resourceUsage().maxRSS / 1024 }, null, 2),
)
