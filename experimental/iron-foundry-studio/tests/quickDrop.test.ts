import test from 'node:test'
import assert from 'node:assert/strict'
import { bounds, indexMesh } from '../../../src/foundry/mesh'
import type { Piece } from '../terrain'
import { firstContact } from '../slide'
import { dropPlan } from '../quickDrop'
import { orderedContact, solveDrop, type DropJob, type Source } from '../slideJob'

const pad = (w: number, l: number, z: number, rise = 0) =>
  indexMesh([0, 0, z, w, 0, z + rise, 0, l, z, w, l, z + rise], [0, 1, 2, 3, 2, 1])
const piece = (id: string, x = 0, y = 0, z = 0): Piece =>
  ({ id, hash: id, position: [x, y, z], scale: 1, rotation: 0, mirror: false })
const source = (piece: Piece): Source => ({ piece, blob: new Blob(), name: piece.id })
const moving = piece('moving', 5, 5, -100)
const mesh = pad(40, 20, -3)
const floor = pad(100, 100, 3)
const ridge = pad(.001, 100, 10)
const support = piece('floor')
function run(p: Piece, neighbours: [Piece, typeof mesh, boolean?][], base = mesh) {
  const job: DropJob = { kind: 'drop', moving: source(p),
    nearby: neighbours.map(([q, , above]) => ({ ...source(q), above: !!above })) }
  return solveDrop(job, async s => s.piece === p ? base : neighbours.find(([q]) => q === s.piece)![1])
}

test('off-center rail wins over a broad floor, regardless of target ordering and provisional ray Z', async () => {
  const rail = piece('rail', 42)
  const original = structuredClone(moving)
  const before = structuredClone(mesh)
  for (const reverse of [false, true]) {
    const entries: [Piece, typeof mesh][] = [[support, floor], [rail, ridge]]
    const { z, face, onTable } = await run(moving, reverse ? entries.reverse() : entries)
    assert.equal(z, 13)
    assert.ok(face && !onTable)
    assert.equal(orderedContact(mesh, { ...moving, position: [5, 5, z] }, ridge, rail)?.kind, 'contact')
  }
  assert.deepEqual(moving, original)
  assert.deepEqual(mesh, before)
  assert.equal((await run(moving, [[support, floor], [piece('beside', 45), ridge]])).z, 6)
  assert.equal((await run(moving, [[piece('away', 50), ridge]])).z, 3)
})

test('mirrored, turned and scaled piece over a slope stops at first contact; not a flat seat', async () => {
  const p = { ...piece('moving', 45, 85, 55), scale: 2, rotation: 90, mirror: true }
  const slope = pad(100, 100, 0, 100)
  const landing = await run(p, [[support, slope]])
  assert.equal(landing.z, 51)
  assert.equal(landing.face, false)
  assert.equal(firstContact(mesh, { ...p, position: [45, 85, landing.z] }, slope, support, '-Z').distance, 0)
})

test('keep an existing load above the base; a forced crush refuses the whole move', async () => {
  const passenger = piece('passenger')
  const overhead = pad(100, 100, 7)
  assert.equal((await run(moving, [[support, floor], [passenger, overhead, true]])).z, 6)
  await assert.rejects(run(moving, [[support, pad(100, 100, 10)], [passenger, overhead, true]], pad(40, 20, 0)), /clearance/)
})

test('broad phase uses complete source bounds, protects upper load and rejects unknowns', () => {
  const piece = { ...moving, position: [5, 5, 10] as Piece['position'] }
  const a = bounds(mesh)
  const assets = new Map([[moving.hash, { bounds: { min: a.low, max: a.high }, name: 'Foot' }],
    [support.hash, { bounds: { min: bounds(floor).low, max: bounds(floor).high }, name: 'Pad' }]])
  const above = { ...support, position: [0, 0, 4] as Piece['position'] }
  const elsewhere = { ...above, id: 'far', position: [110, 0, 4] as Piece['position'] }
  assert.deepEqual(dropPlan(moving, [piece, above, elsewhere], assets).nearby, [{ piece: above, above: true }])
  assert.throws(() => dropPlan({ ...moving, group: 'pair' }, [above], assets), /group/)
  assert.throws(() => dropPlan(moving, [above], new Map()), /dimensions/)
  assert.throws(() => dropPlan(moving, Array.from({ length: 25 }, () => above), assets), /Too many/)
})
