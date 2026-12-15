import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import Module from 'manifold-3d'
import { Builder, extract } from '../../../src/geometry/buildTile'
import { encodeMesh } from '../../../src/geometry/binaryStl'
import { analyse, matches, clearance, type Piece } from '../terrain'
import { contact } from '../contact'
import { crossings } from '../intersections'
import { clean } from '../localRepair'
import { duplicate, rigid } from '../assembly'
import { createHistory } from '../storage'
import { audit, readSource } from '../geometryTopology'
import { executeGeometry } from '../geometryCore'

const api = await Module()
api.setup()
const b = new Builder(api)
const model = (x: number, y = 0, z = 0, w = 10) => extract(b.box(x, y, z, w, w, w), b)
const at = (x: number, id = 'p'): Piece => ({
  id,
  hash: 'a'.repeat(64),
  position: [x, 0, 0],
  mirror: false,
  rotation: 0,
  scale: 1,
})
function tile(width = 22, floor = 3, angle = 0, asym = 0) {
  const wall = b.box(-50, -50, 0, 100, 100, 25)
  const path = b.box(-width / 2 + asym, -51, floor, width, 102, 30)
  return encodeMesh(extract(b.keep(b.keep(wall.subtract(path)).rotate([0, 0, angle])), b))
}

test('support planes recover rotated off-centre openings and different floor elevations', async () => {
  const a = await analyse(tile(22, 3, 27, 6)),
    d = await analyse(tile(22, 6))
  assert.equal(a.ports.length, 2)
  const fit = matches(at(0), at(0, 'q'), a, d)
  assert.equal(fit.length, 4)
  assert.ok(Math.abs(fit[0].pose.position[2] - 3) < 1e-4)
  assert.ok(Math.abs(Math.abs(fit[0].turn) - 27) < 0.01)
  assert.equal(clearance(fit[0].pose, at(0, 'q'), a, d).kind, 'contact')
  assert.equal(matches(at(0), at(0, 'q'), a, await analyse(tile(50))).length, 0)
  assert.equal((await analyse(encodeMesh(model(0)))).ports.length, 0)
})
test('open shells can snap. Data and orientation are untouched', async () => {
  const src = tile(),
    bytes = src.slice(0, -50)
  new DataView(bytes).setUint32(80, (bytes.byteLength - 84) / 50, true)
  const before = bytes.slice(0),
    a = await analyse(bytes)
  const m = await readSource(bytes)
  assert.throws(() => audit(m), /Open edge|volume/)
  assert.ok(a.ports.length)
  assert.ok(matches({ ...at(0), mirror: true }, at(5), a, a).length)
  assert.deepEqual(bytes, before)
})
test('proper crossings, contact, separation, small and large overlap, containment, uncertainty', () => {
  const a = model(0)
  for (const [x, kind] of [
    [11.1, 'separated'],
    [10.001, 'gap'],
    [10, 'contact'],
    [9.999, 'penetration'],
    [5, 'penetration'],
  ] as const)
    assert.equal(contact(api, a, model(x)).kind, kind)
  assert.equal(contact(api, a, model(2, 2, 2, 3)).kind, 'penetration')
  assert.equal(contact(api, a, model(3, 2, 1)).kind, 'crossing')
  const open = { ...a, indices: a.indices.slice(3) }
  assert.equal(contact(api, open, model(2, 2, 2, 3)).kind, 'uncertain')
})
test('explicit repair removes duplicate and zero-area records, refuses holes and loose shells', () => {
  const a = model(0)
  const dirty = { ...a, indices: Uint32Array.from([...a.indices, ...a.indices.slice(0, 3), 0, 0, 0]) }
  const { mesh, report } = clean(dirty)
  audit(a).compare(mesh)
  assert.equal(report.duplicates, 1)
  assert.equal(report.degenerate, 1)
  assert.throws(() => clean({ ...a, indices: a.indices.slice(3) }), /Open edge/)
  const loose = extract(b.keep(b.box(0, 0, 0, 1, 1, 1).add(b.box(5, 0, 0, 1, 1, 1))), b)
  assert.throws(() => clean(loose), /one connected/)
  assert.throws(() => audit(loose, true), /Separate loose/)
})
test('repair rejects a split seam, a third edge incident and an internal sheet', () => {
  const a = model(0)
  const broken = {
    ...a,
    positions: Float32Array.from([...a.positions, 0, 0, 0.00001]),
    indices: a.indices.slice(),
  }
  broken.indices[0] = a.positions.length / 3
  assert.throws(() => clean(broken), /Open edge/)
  const sheet = {
    ...a,
    positions: Float32Array.from([...a.positions, 5, 5, 5]),
    indices: Uint32Array.from([...a.indices, a.indices[0], a.indices[1], a.positions.length / 3]),
  }
  assert.throws(() => clean(sheet), /Non-manifold/)
  const orphan = { ...sheet, indices: Uint32Array.from([...a.indices, 8, 8, 8]) }
  const fixed = clean(orphan)
  assert.equal(fixed.mesh.positions.length, a.positions.length)
  audit(a).compare(fixed.mesh)
})
test('groups remain separate through rigid motion, copy, persistence and history', () => {
  const p = { ...at(0), group: 'g' },
    q = { ...at(10, 'q'), group: 'g', hash: 'b'.repeat(64) }
  const rows = rigid([p, q, at(12, 'r')], p, { ...at(7), group: 'g', rotation: 90 })
  assert.equal(rows[1].position[1], 10)
  assert.equal(rows[2].position[0], 12)
  const copies = duplicate(rows, p)
  assert.deepEqual(
    copies.map((c) => c.hash),
    [p.hash, q.hash],
  )
  assert.notEqual(copies[0].group, p.group)
  assert.equal(copies[1].group, copies[0].group)
  const history = createHistory({ pieces: [p, q], version: 1, favoriteHashes: [] })
  history.commit({ pieces: rows, version: 1, favoriteHashes: [] })
  assert.deepEqual(history.undo()!.pieces, [p, q])
})
test('adaptive intersection predicate includes coplanar overlap but permits a shared diagonal', () => {
  const mesh = {
    positions: Float32Array.from([0, 0, 0, 2, 0, 0, 2, 2, 0, 0, 2, 0, 1, 0.5, 0]),
    indices: Uint32Array.from([0, 1, 2, 0, 2, 3]),
    groups: [],
  }
  assert.deepEqual(crossings(mesh), [])
  mesh.indices[5] = 4
  assert.equal(crossings(mesh).length, 1)
})
const dir = process.env.TERRAIN_DIR
test(
  'private originals, repeated union in both orders and byte-for-byte retention',
  { skip: !dir },
  async () => {
    const bytes = ['02 - Lookout', '04 - Dugout', '01 - Traverse', '03 - Junction'].map(
      (n) => Uint8Array.from(readFileSync(dir + '/' + n + '.stl')).buffer,
    )
    const backup = bytes.map((b) => b.slice(0))
    const terrain = await Promise.all(bytes.map(analyse))
    assert.deepEqual(
      terrain.map((a) => a.ports.length),
      [2, 2, 2, 3],
    )
    const fits = matches(at(148), at(0, 'q'), terrain[1], terrain[0])
    assert.equal(fits.length, 4)
    assert.deepEqual(fits[0].pose.position, [150, 0, 0])
    assert.equal(fits[0].center[2], 3)
    assert.equal(fits[0].width, 43)
    assert.equal(fits[0].widthDelta, 0)
    assert.equal(fits[0].gap, 0)
    assert.equal(fits[0].step, 0)
    const inputs = bytes.slice(0, 2).map((bytes, i) => ({ ...at(149.8 * i), bytes }))
    await assert.rejects(executeGeometry(api, { kind: 'join', parts: inputs }), /Crossing/)
    const parts = []
    for (const [i, part] of inputs.entries()) {
      assert.equal(crossings(await readSource(part.bytes)).length, [283, 11][i])
      const repaired = await executeGeometry(api, { kind: 'mend', parts: [part] })
      assert.equal(repaired.byteLength, part.bytes.byteLength)
      assert.equal(crossings(await readSource(repaired)).length, 0)
      parts.push({ ...part, bytes: repaired })
    }
    const sha = (x: ArrayBuffer) => createHash('sha256').update(new Uint8Array(x)).digest('hex')
    const joined = await executeGeometry(api, { kind: 'join', parts })
    const reverse = await executeGeometry(api, { kind: 'join', parts: parts.slice().reverse() })
    assert.equal(sha(joined), sha(reverse))
    assert.equal(sha(joined), '339714544047cb4f346f7369b7cf42d6edf1c29eb6b5a40e398f2ee6a19522f8')
    assert.deepEqual(bytes, backup)
  },
)
