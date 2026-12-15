import assert from 'node:assert/strict'
import test from 'node:test'
import type { Mesh } from '../../../src/foundry/mesh'
import type { Piece } from '../terrain'
import { firstContact, advanced } from '../slide'
import { approach, inPath, orderedContact, solveSlide, type Source } from '../slideJob'

function piece(id: string, x = 0, y = 0, z = 0): Piece {
  return { id, position: [x, y, z], hash: id, rotation: 0, scale: 1, mirror: false }
}
function triangles(...vertices: number[]): Mesh {
  return {
    positions: Float32Array.from(vertices),
    indices: Uint32Array.from({ length: vertices.length / 3 }, (_, i) => i),
    groups: [],
  }
}
const flat = triangles(0, 0, 0, 0, 10, 0, 0, 0, 10)
const p = piece('moving', 3),
  q = piece('target')
const source = (piece: Piece): Source => ({ piece, blob: new Blob(), name: piece.id })
const job = { moving: source(p), target: source(q), direction: '-X' as const, automatic: false, nearby: [] }

test('overlapping projections without any interior vertices, first hit on crossing edges', () => {
  const a = triangles(0, -5, -1, 0, 5, -1, 0, 0, 1)
  const b = triangles(0, -1, 5, 0, -1, -5, 0, 1, 0)
  const hit = firstContact(a, p, b, q, '-X')
  assert.equal(hit.distance, 3)
  assert.ok(hit.face)
  assert.equal(firstContact(a, p, b, piece('offset', 0, 20), '-X').distance, Infinity)
  assert.throws(() => firstContact(a, p, b, q, '-X', 0), /Too many/)
})

test('edge-on ridges, collapsed projections and isolated protrusions stop the entire piece', () => {
  const line = triangles(1, 1, 1, 0, 1, 1, 0, 9, 1)
  const edge = triangles(0, 4, 1, 1, 4, 1, 0, 7, 1)
  const vertex = triangles(1, 4, 1, 2, 4, 1, 0, 4, 1)
  assert.equal(firstContact(line, q, edge, p, '+X').distance, 3 - 5 / 8)
  assert.equal(firstContact(vertex, q, edge, p, '+X').distance, 1)
  const obstacle = triangles(...flat.positions, 1, 1, 1, 0, 1, 2, 0, 2, 1)
  const hit = firstContact(flat, p, obstacle, q, '-X')
  assert.equal(hit.distance, 2)
  assert.equal(hit.face, false)
})

test('recessed seam enters overlapping bounds without collision and keeps source data and offset', async () => {
  const recessed = triangles(...flat.positions, 2, 15, 0, 2, 20, 0, 2, 15, 2)
  const mesh = structuredClone(recessed)
  const x = piece('moving', 3, 2, 1)
  const result = await solveSlide({ ...job, moving: source(x) }, async (s) =>
    s.piece === q ? recessed : flat,
  )
  assert.deepEqual(result.pose.position, [0, 2, 1])
  assert.deepEqual(recessed, mesh)
  assert.deepEqual(x.position, [3, 2, 1])
  assert.equal(orderedContact(flat, result.pose, mesh, q)?.kind, 'contact')
})

test('automatic suggestion requires a patch, manual first contact warns, no tunnelling', async () => {
  const peak = triangles(1, 1, 1, 0, 1, 2, 0, 2, 1)
  const load = async (s: Source) => (s.piece === q ? peak : flat)
  await assert.rejects(solveSlide({ ...job, automatic: true }, load), /No close flat/)
  const hit = await solveSlide(job, load)
  assert.equal(hit.face, false)
  assert.ok(hit.distance < 2 && hit.distance > 1.99999)
  assert.equal(orderedContact(flat, hit.pose, peak, q)?.kind, 'contact')
  await assert.rejects(solveSlide({ ...job, moving: source(piece('past', 0.9)) }, load), /Past first/)
  await assert.rejects(solveSlide({ ...job, moving: source(piece('aside', 2, 20)) }, load), /miss/)
})

test('the full path includes obstacles between two clear endpoints, concurrent touch and clear neighbours', async () => {
  const run = (x: number, y = 0) =>
    solveSlide({ ...job, nearby: [source(piece('third', x, y))] }, async () => flat)
  await assert.rejects(run(1), /blocked.*third/)
  assert.equal((await run(0)).touching, 1)
  assert.equal((await run(1, 11)).distance, 3)
  assert.equal((await run(4)).distance, 3)
  await assert.rejects(
    solveSlide({ ...job, moving: source({ ...p, group: 'g' }) }, async () => flat),
    /one moving/,
  )
})

test('slide along an existing floor, but stop if the floor projects through the part', async () => {
  const floor = triangles(-5, -5, 0, 15, -5, 0, -5, 15, 0)
  const run = (z: number) =>
    solveSlide({ ...job, nearby: [source(piece('floor', 0, 0, z))] }, async (s) =>
      s.piece.id === 'floor' ? floor : flat,
    )
  assert.equal((await run(0)).touching, 1)
  await assert.rejects(run(0.001), /blocked.*floor/)
})

test('scaled, rotated, mirrored and vertical slides retain double precision across serialization', () => {
  const m = { ...piece('one', -1100, 3), rotation: 90, mirror: true, scale: 1.5 }
  const b = { ...m, id: 'two', position: [-1100, 4.12345678, 0] as Piece['position'] }
  const hit = firstContact(flat, m, flat, b, '+Y')
  assert.ok(Math.abs(hit.distance - 1.12345678) < 1e-10)
  assert.equal(
    orderedContact(flat, JSON.parse(JSON.stringify(advanced(m, '+Y', hit.distance))), flat, b)?.kind,
    'contact',
  )
  const pad = triangles(0, 0, 0, 10, 0, 0, 0, 10, 0)
  assert.equal(firstContact(pad, piece('top', 2, 2, 6), pad, q, '-Z').distance, 6)
  const one = { low: [0, 0, 0] as Piece['position'], high: [1, 1, 1] as Piece['position'], ports: [] }
  assert.deepEqual(approach(p, one, q, one), ['-X'])
  assert.ok(inPath(p, one, piece('edge', 1, 1), one, '-X'))
  assert.ok(!inPath(p, one, piece('outside', 1, 2), one, '-X'))
})

test('quarter turn with decimal offsets retries without accepting any penetration', async () => {
  const m = { ...piece('moving', 0, 0.4), rotation: 90 }
  const t = { ...piece('target', 0, 0.1), rotation: 90 }
  const request = { ...job, moving: source(m), target: source(t), direction: '-Y' as const, automatic: true }
  const load = async () => flat
  const first = firstContact(flat, m, flat, t, '-Y')
  assert.ok(firstContact(flat, advanced(m, '-Y', first.distance), flat, t, '-Y').distance < 0)
  const result = await solveSlide(request, load)
  const check = firstContact(flat, result.pose, flat, t, '-Y')
  assert.ok(check.distance >= 0 && check.distance <= 1e-7 && check.face)
  assert.equal(orderedContact(flat, result.pose, flat, t)?.kind, 'contact')
  const past = { ...m, position: [0, 0.1 - 1e-10, 0] as Piece['position'] }
  await assert.rejects(solveSlide({ ...request, moving: source(past) }, load), /Past first/)
  const third = { ...piece('third', 0, 0.100001), rotation: 90 }
  await assert.rejects(solveSlide({ ...request, nearby: [source(third)] }, load), /blocked.*third/)
})
