import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import Module from 'manifold-3d'
import { Builder, extract } from '../../../src/geometry/buildTile'
import { gridSolid } from '../../../src/geometry/terrain'
import { encodeMesh, verifyStl } from '../../../src/geometry/binaryStl'
import { bounds, decode, inspect } from '../../../src/foundry/mesh'
import { runGeometry, STUDIO_SOLID_FACES, type GeometryPart, type GeometryRequest } from '../geometry'
import { executeGeometry } from '../geometryCore'
import { audit, orientClosedShell, readSource } from '../geometryTopology'

const api = await Module()
api.setup()
const b = new Builder(api)
const box = extract(b.box(0, 0, 0, 10, 8, 6), b)
const original = encodeMesh(box)
b.release()
const part: GeometryPart = { position: [0, 0, 0], mirror: false, scale: 1, rotation: 0, bytes: original }
const at = (x: number, z = 0): GeometryPart => ({ ...part, position: [x, 0, z] })
const run = (job: GeometryRequest) => executeGeometry(api, job)
const example = (name: string) => Uint8Array.from(readFileSync(new URL('../../../examples/' + name, import.meta.url))).buffer
async function report(job: GeometryRequest) {
  const bytes = await run(job)
  assert.match(new TextDecoder().decode(bytes.slice(0, 80)), /not print-qualified/)
  const r = inspect(await decode('result.stl', bytes)).report
  assert.ok(r.solid)
  assert.equal(r.shells, 1)
  return r
}
test('world Z cuts keep the requested side, are capped and preserve inputs', async () => {
  const before = original.slice(0)
  for (const keep of ['above', 'below'] as const) {
    const r = await report({ kind: 'cut', parts: [at(0, 3)], z: 5, keep })
    assert.deepEqual([r.low[2], r.high[2]], keep === 'above' ? [5, 9] : [3, 5])
    assert.ok(Math.abs(r.volume - (keep === 'above' ? 320 : 160)) < 1e-7)
  }
  const crop = await report({ kind: 'crop', parts: [part], z: 1, maxZ: 5 })
  assert.deepEqual([crop.low[2], crop.high[2]], [1, 5])
  const flat = await run({ kind: 'flatten', parts: [at(7, -3)], z: -1 })
  verifyStl(flat)
  assert.deepEqual(bounds(await readSource(flat)), { low: [7, 0, 0], high: [17, 8, 4], mm: [10, 8, 4] })
  assert.deepEqual(original, before)
})

test('export bakes mirror X then uniform scale then Z rotation and translation', async () => {
  const r = await report({ kind: 'export', parts: [{ ...part, position: [4, 7, 3], scale: 2, mirror: true, rotation: 90 }] })
  assert.deepEqual(r.low, [-12, -13, 3])
  assert.deepEqual(r.high, [4, 7, 15])
  assert.equal(r.triangles, box.indices.length / 3)
  assert.equal(r.volume, 3840)
})

test('join and multipart export require actual overlap, not contact or concatenation', async () => {
  const union = await report({ kind: 'join', parts: [part, at(5)] })
  assert.ok(Math.abs(union.volume - 720) < 1e-7)
  const bridge = await report({ kind: 'export', parts: [part, at(16), at(8)] })
  assert.ok(Math.abs(bridge.volume - 1248) < 1e-7)
  for (const x of [10, 12]) {
    for (const kind of ['join', 'export'] as const)
      await assert.rejects(run({ kind, parts: [part, at(x)] }), /overlap/)
  }
  await assert.rejects(run({ kind: 'join', parts: [part] }))
})

test('fix face winding only: global inversion and mixed triangles; all exact oriented faces recovered', async () => {
  for (const mask of [1, 2, 83, 0xfff]) {
    const src = structuredClone(box)
    for (let i = 0; i < src.indices.length; i += 3) {
      if (mask & (1 << (i / 3))) {
        const tmp = src.indices[i + 1]
        src.indices[i + 1] = src.indices[i + 2]
        src.indices[i + 2] = tmp
      }
    }
    const before = encodeMesh(src)
    const input = { ...part, bytes: before.slice(0) }
    await assert.rejects(run({ kind: 'export', parts: [input] }))
    const repaired = await run({ kind: 'repair', parts: [input] })
    assert.deepEqual(input.bytes, before)
    audit(box).compare(await readSource(repaired))
    assert.equal(verifyStl(repaired), 12)
  }
  await assert.rejects(run({ kind: 'repair', parts: [part] }), /already consistent/)
  await assert.rejects(run({ kind: 'repair', parts: [part, at(5)] }))
})

test('open edges, duplicates, damaged records, nonfinite normals/coordinates and multiple shells fail closed', async () => {
  const hole = original.slice(0, -50)
  new DataView(hole).setUint32(80, 11, true)
  const duplicate = original.slice(0)
  new Uint8Array(duplicate).copyWithin(84, 134, 184)
  const badNormal = original.slice(0), badPoint = original.slice(0)
  new DataView(badNormal).setFloat32(84, NaN, true)
  new DataView(badPoint).setFloat32(96, Infinity, true)
  const multi = example('iron-foundry/ruin-and-pier.stl')
  for (const bytes of [hole, duplicate, original.slice(0, -1), badNormal, badPoint, multi]) {
    const before = bytes.slice(0)
    for (const kind of ['repair', 'export', 'cut'] as const)
      await assert.rejects(run({ kind, z: 2, parts: [{ ...part, bytes }] }))
    assert.deepEqual(bytes, before)
  }
  assert.throws(() => orientClosedShell({ ...box, indices: box.indices.slice(0, -3) }), /Open edge/)
})

test('retention screen detects changed winding or a shifted vertex independent of triangle count', () => {
  const check = audit(box)
  assert.equal(check.retained(box, 1, Infinity, 0), 2)
  const flipped = structuredClone(box)
  const f = flipped.indices
  ;[f[0], f[1]] = [f[1], f[0]]
  assert.throws(() => check.retained(flipped, -Infinity, Infinity, 0), /rewritten/)
  const shifted = structuredClone(box)
  shifted.positions[0] += 0.01
  assert.throws(() => check.retained(shifted, -Infinity, Infinity, 0), /vertex/)
})

test('real repository wall and reel fixtures: flatten, crop, clean export, union', async () => {
  const wall = { ...part, bytes: example('iron-foundry/salvaged-wall.stl') }
  const reel = { ...part, bytes: example('scenic-props/cable-reel.stl') }
  assert.equal((await report({ kind: 'export', parts: [wall] })).triangles, 1084)
  const r = await report({ kind: 'flatten', z: 1.125, parts: [wall] })
  assert.ok(Math.abs(r.low[2]) < 1e-6)
  const crop = await report({ kind: 'crop', z: 1.125, maxZ: 6.125, parts: [wall] })
  assert.deepEqual([crop.low[2], crop.high[2]], [1.125, 6.125])
  const join = await report({ kind: 'join', parts: [reel, { ...reel, position: [5, 0, 0] }] })
  assert.ok(join.volume > 1800 && join.volume < 1900)
})

test('invalid poses, planes, over-budget jobs and aborted requests publish nothing', async () => {
  for (const bad of [{ ...part, scale: 0 }, { ...part, rotation: NaN }, at(Infinity)])
    await assert.rejects(run({ kind: 'export', parts: [bad] }))
  for (const z of [-1, 8, Infinity, NaN])
    await assert.rejects(run({ kind: 'cut', parts: [part], z }))
  await assert.rejects(run({ kind: 'crop', parts: [part], z: 4, maxZ: 3 }))
  const bytes = new ArrayBuffer(84 + 50 * (STUDIO_SOLID_FACES + 1))
  new DataView(bytes).setUint32(80, STUDIO_SOLID_FACES + 1, true)
  await assert.rejects(runGeometry({ kind: 'export', parts: [{ ...part, bytes }] }), /1,100,000/)
  await assert.rejects(runGeometry({ kind: 'export', parts: [part] }, AbortSignal.abort()), { name: 'AbortError' })
})

if (process.env.STUDIO_DENSE_GRID === '1') test('synthetic dense single-shell grid: verify both halves and retained detail', async () => {
  const axis = Array.from({ length: 739 }, (_, i) => i * 0.125)
  const build = new Builder(api)
  let src
  try {
    src = extract(build.keep(gridSolid(api, axis, axis, 0, (x, y) => 10 + 0.2 * Math.sin(x * 3) * Math.cos(y * 3))), build)
  } finally {
    build.release()
  }
  const dense = { ...part, bytes: encodeMesh(src) }
  assert.equal(src.indices.length / 3, 1098144)
  const upper = await readSource(await run({ kind: 'flatten', parts: [dense], z: 6 }))
  const checked = audit(upper)
  assert.equal(checked.retained(src, 6, Infinity, -6), 1089288)
  const lower = await readSource(await run({ kind: 'cut', parts: [dense], z: 6, keep: 'below' }))
  const v = audit(lower).volume
  assert.ok(Math.abs(v - 92.25 * 92.25 * 6) < 1e-6)
  assert.ok(Math.abs(v + checked.volume - audit(src).volume) < 1e-4)
})
