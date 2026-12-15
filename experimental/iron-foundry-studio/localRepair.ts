import { orientClosedShell, signedVolume } from './geometryTopology'
import { Vector3 } from 'three'
import type { Mesh } from '../../src/foundry/mesh'
import { crossings, FaceTree, predicate } from './intersections'

// Only the explicit repair operation can remove redundant records.
export function clean(source: Mesh) {
  const { positions: p, indices: f } = source
  const kept = new Uint32Array(f.length),
    seen = new Set<string>()
  let end = 0,
    duplicates = 0,
    degenerate = 0
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3()
  for (let i = 0; i < f.length; i += 3) {
    a.fromArray(p, 3 * f[i])
    b.fromArray(p, 3 * f[i + 1])
    c.fromArray(p, 3 * f[i + 2])
    if (b.sub(a).cross(c.sub(a)).lengthSq() === 0) {
      degenerate++
      continue
    }
    const [u, v, w] = [f[i], f[i + 1], f[i + 2]].sort((x, y) => x - y)
    const key = u + ',' + v + ',' + w
    if (seen.has(key)) {
      duplicates++
      continue
    }
    seen.add(key)
    for (let k = 0; k < 3; k++) kept[end++] = f[i + k]
  }
  if (!end) throw Error('No intact triangles to repair.')
  // A removed zero-area record may have been the only use of a point.
  // Drop unreferenced indices only. Never move or merge retained vertices.
  let positions = p
  if (degenerate) {
    const remap = new Int32Array(p.length / 3).fill(-1)
    const compact = new Float32Array(p.length)
    let count = 0
    for (let h = 0; h < end; h++) {
      const id = kept[h]
      if (remap[id] === -1) {
        compact.set(p.subarray(id * 3, id * 3 + 3), 3 * count)
        remap[id] = count++
      }
      kept[h] = remap[id]
    }
    positions = compact.slice(0, count * 3)
  }
  const input = { positions, indices: kept.slice(0, end), groups: [] }
  const mesh = orientClosedShell(input, true)
  let reversed = 0
  for (let i = 1; i < end; i += 3) if (kept[i] !== mesh.indices[i]) reversed++
  const before = signedVolume(mesh)
  const pairs = crossings(mesh, 1001)
  const { moved, max } = pairs.length ? untangle(mesh, pairs) : { moved: 0, max: 0 }
  if (!moved && !duplicates && !degenerate && !reversed)
    throw Error('No local repair needed. Keep the original.')
  const delta = signedVolume(mesh) - before
  if (Math.abs(delta) > before * 0.001 || max > 0.15)
    throw Error('Local repair changed too much detail. Keep the originals and use Group.')
  return {
    mesh,
    report: { duplicates, degenerate, reversed, crossings: pairs.length, moved, max, volumeChange: delta },
  }
}

// Retain connectivity. Only vertices on crossing faces may move. Search
// shortest improving displacements first, then re-index and audit the STL.
export function untangle(mesh: Mesh, pairs: number[][], cap = 0.15) {
  if (pairs.length > 1000) throw Error('Too many crossings for a local repair. Try a clean source.')
  const p = mesh.positions,
    original = p.slice(),
    f = mesh.indices
  const tree = new FaceTree(mesh),
    test = predicate(mesh)
  const incident = new Map<number, number[]>()
  for (const pair of pairs) for (const i of pair) for (let j = 0; j < 3; j++) incident.set(f[3 * i + j], [])
  for (let h = 0; h < f.length; h++) incident.get(f[h])?.push(Math.floor(h / 3))
  const point = (i: number) => new Vector3().fromArray(p, i * 3)
  const normal = (i: number) => {
    const a = point(f[3 * i])
    return point(f[3 * i + 1])
      .sub(a)
      .cross(point(f[3 * i + 2]).sub(a))
  }
  let remaining = pairs,
    work = 0
  for (let pass = 0; pass < 8 && remaining.length; pass++) {
    const vertices = new Map<number, number>()
    for (const pair of remaining)
      for (const i of pair)
        for (let j = 0; j < 3; j++) {
          const v = f[i * 3 + j]
          if (incident.has(v)) vertices.set(v, (vertices.get(v) ?? 0) + 1)
        }
    let changes = 0
    for (const [v] of [...vertices].sort((a, b) => b[1] - a[1])) {
      const faces = incident.get(v)!,
        neighbours: number[][] = []
      for (const i of faces)
        tree.query(
          tree.boxes,
          6 * i,
          (j) => {
            if (neighbours.length > 250000)
              throw Error('Local repair neighbourhood is too large. Try a clean copy.')
            if (i !== j && (!faces.includes(j) || i < j)) neighbours.push([i, j])
          },
          cap * 2,
        )
      const count = (stop: number) => {
        let n = 0
        for (const [i, j] of neighbours) {
          if (++work > 150_000_000) throw Error('Local repair exceeded its check budget. Try a clean source.')
          let ok = true
          for (let k = 0; k < 3; k++) {
            const a = p[3 * f[3 * i] + k],
              b = p[3 * f[3 * i + 1] + k],
              c = p[3 * f[3 * i + 2] + k]
            const d = p[3 * f[3 * j] + k],
              e = p[3 * f[3 * j + 1] + k],
              g = p[3 * f[3 * j + 2] + k]
            if (Math.min(a, b, c) > Math.max(d, e, g) || Math.min(d, e, g) > Math.max(a, b, c)) {
              ok = false
              break
            }
          }
          if (ok && test(i, j) && ++n >= stop) break
        }
        return n
      }
      let best = count(Infinity)
      if (!best) continue
      const start = point(v),
        origin = new Vector3().fromArray(original, 3 * v),
        mean = new Vector3()
      const dirs = [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)]
      for (const i of faces) {
        dirs.push(normal(i).normalize())
        for (let k = 0; k < 3; k++) mean.add(point(f[3 * i + k]).sub(start))
      }
      dirs.push(mean.normalize())
      let target = start
      search: for (const size of [0.0005, 0.002, 0.006, 0.015, 0.035, 0.065, 0.1, 0.1499]) {
        for (const d of dirs)
          for (const sign of [1, -1]) {
            start
              .clone()
              .addScaledVector(d, size * sign)
              .toArray(p, 3 * v)
            const candidate = point(v)
            if (candidate.distanceTo(origin) > cap || faces.some((i) => normal(i).lengthSq() < 1e-20)) continue
            const n = count(best)
            if (n < best) {
              best = n
              target = candidate
              if (!n) break search
            }
          }
      }
      target.toArray(p, 3 * v)
      if (target !== start) changes++
    }
    if (!changes) {
      // Simultaneous one-ring relaxation can escape folds for which
      // moving any one vertex merely transfers the crossing to its neighbour.
      const moves = new Map<number, Vector3>()
      for (const [v] of vertices) {
        const mean = new Vector3(),
          faces = incident.get(v)!
        for (const i of faces) for (let k = 0; k < 3; k++) mean.add(point(f[3 * i + k]))
        const origin = new Vector3().fromArray(original, 3 * v)
        const trial = point(v).lerp(mean.divideScalar(3 * faces.length), 0.45)
        moves.set(
          v,
          trial
            .sub(origin)
            .clampLength(0, cap * 0.999)
            .add(origin),
        )
      }
      for (const [v, pos] of moves) pos.toArray(p, 3 * v)
    }
    remaining = []
    for (const faces of incident.values())
      for (const i of faces)
        tree.query(
          tree.boxes,
          6 * i,
          (j) => {
            if (remaining.length > 100000 || ++work > 150000000)
              throw Error('Local repair exceeded its budget.')
            if (i !== j && test(i, j)) remaining.push([i, j])
          },
          2 * cap,
        )
  }
  if (remaining.length) throw Error('Crossings remain after local repair. Keep the originals and use Group.')
  const shifts = [...incident.keys()].map((v) => point(v).distanceTo(new Vector3().fromArray(original, v * 3)))
  return { moved: shifts.filter(Boolean).length, max: Math.max(0, ...shifts) }
}
