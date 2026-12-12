import test from 'node:test'
import assert from 'node:assert/strict'
import Module from 'manifold-3d'
import { Builder, extract } from '../src/geometry/buildTile'
import { binaryStl, encodeMesh, verifyStl } from '../src/geometry/binaryStl'
import { decode, inspect, indexMesh, bounds } from '../src/foundry/mesh'
import { apply, compareRepair } from '../src/foundry/operations'
import { ingest, MeshCache } from '../src/foundry/library'
const api = await Module()
api.setup()
function cube(x = 0, z = 0, w = 10) {
  const b = new Builder(api)
  try {
    return extract(b.box(x, 0, z, w, 10, 10), b)
  } finally {
    b.release()
  }
}
const a = cube()
test('native import, binary solid header, exact duplicate hashing, ASCII and malformed tables', async () => {
  const bytes = binaryStl(a)
  new Uint8Array(bytes).set(new TextEncoder().encode('solid'))
  const f = new Blob([bytes]),
    original = await ingest('mesh.stl', f)
  assert.equal(original.asset.id, (await ingest('other.stl', f)).asset.id)
  assert.deepEqual(original.asset.report.mm, [10, 10, 10])
  const ascii = new TextEncoder().encode(
    'solid a\nfacet normal 0 0 1 outer loop vertex 0 0 0 vertex 1e1 0 0 vertex 0 1 0 endloop endfacet\nendsolid a',
  )
  assert.equal(inspect(await decode('a.stl', ascii.buffer)).report.open, 3)
  await assert.rejects(decode('a.stl', ascii.slice(0, -15).buffer))
  await assert.rejects(decode('a.stl', bytes.slice(0, -1)))
  new DataView(bytes).setFloat32(96, NaN, true)
  await assert.rejects(decode('a.stl', bytes))
})
test('scale, pivot, mirror, orientation, copy and repairs', () => {
  const original = a.positions.slice()
  const turned = apply(api, a, {
    kind: 'pose',
    pose: { move: [2, 0, 0], scale: [-2, 1, 3], pivot: [5, 5, 0], degrees: [0, 0, 90] },
  })
  assert.deepEqual(bounds(turned), { low: [2, -5, 0], high: [12, 15, 30], mm: [10, 20, 30] })
  assert.equal(inspect(turned).report.volume, 6000)
  assert.deepEqual(a.positions, original)
  assert.equal(inspect(apply(api, a, { kind: 'flip' })).report.inverted, 1)
  const bad = indexMesh(a.positions, [...a.indices, ...a.indices.slice(0, 3), 0, 0, 0])
  const fixed = apply(api, bad, { kind: 'cleanup' })
  const comparison = compareRepair(bad, fixed)
  assert.equal(comparison.original.duplicates, 1)
  assert.ok(comparison.original.nonManifold)
  assert.equal(comparison.retainedVertexDeviationMm, 0)
  assert.ok(comparison.repaired.solid)
  assert.throws(() => apply(api, a, { kind: 'pose', pose: { scale: [0, 1, 1] } }))
})
test('closed plane cuts, base removal, crop, mounting recess, CSG and split', async () => {
  for (const keep of ['positive', 'negative'] as const) {
    const half = apply(api, a, { kind: 'cut', normal: [0, 0, 1], offset: 4, keep })
    assert.equal(bounds(half).mm[2], keep === 'positive' ? 6 : 4)
    verifyStl(binaryStl(apply(api, half, { kind: 'ground' })))
  }
  for (const [kind, expected] of [
    ['union', 1500],
    ['subtract', 500],
    ['intersect', 500],
  ] as const) {
    const out = apply(api, a, { kind }, [cube(5)])
    assert.ok(Math.abs(inspect(out).report.volume - expected) < 1e-6)
  }
  for (const kind of ['crop', 'recess'] as const)
    assert.ok(inspect(apply(api, a, { kind, low: [1, 1, 4], high: [6, 6, 11] })).report.solid)
  assert.throws(() => apply(api, a, { kind: 'intersect' }, [cube(20)]))
  const pair = await decode('pair.stl', encodeMesh(apply(api, a, { kind: 'union' }, [cube(20, 4)])))
  assert.equal(inspect(pair).report.floating, 1)
  assert.equal(inspect(pair).report.shells, 2)
  assert.equal(inspect(apply(api, pair, { kind: 'shell', index: 1 })).report.shells, 1)
  const cache = new MeshCache(a.positions.byteLength + a.indices.byteLength)
  cache.put('a', a)
  cache.put('b', a)
  assert.equal(cache.get('a'), undefined)
  assert.equal(cache.get('b'), a)
})

import { readFileSync, existsSync } from 'node:fs'
import {
  blank,
  resolveParts,
  parseScene,
  scatter,
  publish,
  qualify,
  arrange,
  History,
  withChassis,
} from '../src/foundry/scene'
import { unpack } from '../src/foundry/library'
import { importedMeshes } from '../src/geometry/buildTile'
import { LIBRARY } from '../src/geometry/profile'
import { restoreProject } from '../src/workers/restoreProject'

test('explicit support modes never promote an elevated ledge to strict', () => {
  const table = apply(api, cube(3, 0, 4), { kind: 'union' }, [cube(0, 8)])
  assert.throws(() => qualify(api, table, 'strict'), /45°/)
  for (const mode of ['conventional', 'detail'] as const) {
    const r = qualify(api, table, mode)
    assert.equal(r.supportFree, false)
    assert.ok(r.report.steep)
    assert.equal(r.report.nozzle, mode === 'detail' ? '0.2mm' : '0.4mm')
    assert.throws(() => verifyStl(r.bytes))
  }
})
test('portable scene, registry rollback, strict and guided project fidelity', async () => {
  const blob = new Blob([readFileSync('examples/iron-foundry/relay.iron')])
  const { scene, entries } = await unpack(blob)
  const meshes = new Map<string, typeof a>()
  for (const { asset, blob: b } of entries)
    meshes.set(asset.id, await decode(asset.file, await b.arrayBuffer()))
  const s = parseScene(scene!),
    parts = resolveParts(s, meshes)
  const before = [...importedMeshes.keys()],
    defs = Object.keys(LIBRARY)
  assert.throws(() =>
    withChassis(s, parts, () => {
      throw Error('cancelled')
    }),
  )
  const out = publish(api, s, parts, 'strict')
  assert.equal(verifyStl(out.bytes), 19872)
  assert.deepEqual([...importedMeshes.keys()], before)
  assert.deepEqual(Object.keys(LIBRARY), defs)
  const project = publish(api, s, parts, 'project')
  const loaded = restoreProject(api, new TextDecoder().decode(project.bytes))
  assert.deepEqual(binaryStl(loaded.mesh), out.bytes)
  await assert.rejects(unpack(blob.slice(0, -1)))
})
test('freeform hierarchy, snap, history, safe seeded scatter and perimeter', () => {
  const meshes = new Map([['cube', a]])
  const s = blank()
  s.mode = 'free'
  s.nodes = [
    { key: 'group', pose: { move: [100, 0, 0] } },
    { key: 'child', asset: 'cube', parent: 'group', pose: { move: [1, 2, 0] } },
  ]
  const history = new History(s)
  history.set(arrange(s, ['group', 'child'], [3, 0, 0], 5))
  assert.deepEqual(bounds(resolveParts(history.current, meshes)[0].mesh).low, [106, 2, 0])
  history.undo()
  assert.deepEqual(history.current, s)
  history.redo()
  assert.equal(history.current.nodes[0].pose.move![0], 105)
  s.nodes[0].parent = 'child'
  assert.throws(() => parseScene(JSON.stringify(s)))
  const next = scatter(blank(), meshes, 'cube', 4, 55)
  assert.equal(next.nodes.length, 4)
  assert.deepEqual(scatter(blank(), meshes, 'cube', 4, 55), next)
  withChassis(next, resolveParts(next, meshes), () => {})
  next.nodes[0].pose.move = [58, 42, 0]
  assert.throws(() => withChassis(next, resolveParts(next, meshes), () => {}))
  next.nodes[0].zone = 'TRENCH_FLOOR'
  next.nodes[0].pose.move = [0, 0, 0]
  assert.throws(() => withChassis(next, resolveParts(next, meshes), () => {}), /32 mm/)
})
test('STL beyond legacy prop budget retains all faces and rejects forged counts', async () => {
  const bytes = new ArrayBuffer(84 + 50 * 180001),
    v = new DataView(bytes)
  v.setUint32(80, 180001, true)
  for (let i = 0; i < 180001; i++) v.setFloat32(96 + 50 * i, i, true)
  const m = await decode('dense.stl', bytes)
  assert.equal(m.indices.length, 3 * 180001)
  v.setUint32(80, 0xffffffff, true)
  await assert.rejects(decode('dense.stl', bytes))
})
for (const size of ['04', '02']) {
  const original = 'src/assets/siege-lines/sl-duckboards-' + size + '.stl',
    fixed = 'examples/siege-lines-corrections/generated/sl-duckboards-relief-' + size + '.stl'
  test(
    'Siege Lines original versus corrected relief ' + size,
    { skip: !existsSync(original) || !existsSync(fixed) },
    async () => {
      for (const path of [original, fixed]) {
        const mesh = await decode(path, Uint8Array.from(readFileSync(path)).buffer)
        const r = qualify(api, mesh, 'conventional')
        assert.equal(r.supportFree, path === fixed)
        assert.equal(r.report.steep > 0, path === original)
      }
    },
  )
}

test('bed orientation and angled cut preserve geometry with watertight caps', () => {
  for (const face of ['+X', '-X', '+Y', '-Y', '+Z', '-Z']) {
    const m = apply(api, cube(2, 4, 7), { kind: 'bed', face })
    assert.equal(bounds(m).low[2], 0)
    assert.ok(inspect(m).report.solid)
  }
  const out = apply(api, a, { kind: 'cut', normal: [1, 0, 1], offset: 4, keep: 'negative' })
  assert.equal(inspect(out).report.open, 0)
  assert.ok(inspect(out).report.solid)
})
test('winding conflicts and non-adjacent crossings are actionable', () => {
  const bad = structuredClone(a)
  ;[bad.indices[0], bad.indices[1]] = [bad.indices[1], bad.indices[0]]
  assert.equal(inspect(bad).report.winding, 3)
  assert.throws(() => apply(api, bad, { kind: 'union' }, [cube(4)]))
  const crossing = indexMesh([0, 0, 0, 4, 0, 0, 0, 4, 0, 1, 1, -1, 1, 1, 1, 2, 2, 1])
  assert.deepEqual(inspect(crossing).report.crossing, [0, 1])
})
