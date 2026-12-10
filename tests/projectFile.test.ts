import assert from 'node:assert/strict'
import test from 'node:test'
import { initialTile, LIBRARY } from '../src/geometry/profile'
import { parseProject, serializeProject, MAX_PROJECT_BYTES, type TileProject, type ProjectAsset } from '../src/editor/projectFile'

function mesh(kind: ProjectAsset['kind']): ProjectAsset {
  // Two labelled triangle runs on a tetrahedron. Keep negative zero and float32 precision observable.
  return {kind, def: {label: 'Débris', allowedZones: ['BERM_TOP'], width: 2, depth: 2, height: 1,
    embedDepthMm: 0.6, allowRotate90: true}, item: {
    positions: new Float32Array([-1,-1,-0, 1,-1,0, 0,1,0, 0,0,1]),
    indices: new Uint32Array([0,2,1, 0,1,3, 1,2,3, 2,0,3]),
    groups: [{start: 0,count: 6,finish: 'crate',owner: 'original-A'}, {start: 6,count: 6,finish: 'earth'}]}}
}
function sample(): TileProject {
  return {tile: {...structuredClone(initialTile), seed: 4294967295, wear: 0, nozzle: '0.2mm',
    wallStyle: 'Corrugated iron', theme: 'Mud & earth', turn: 3, shape: '90° Corner', step: true,
    props: [...initialTile.props, {...initialTile.props[0], kind: 'import-A', id: 'one', q: 2},
      {...initialTile.props[0], kind: 'import-A', id: 'two', x: 24}]},
    assets: [mesh('import-A'), mesh('import-unplaced')]}
}
test('editable tile, IDs, shared references, unplaced assets, run labels and exact mesh bytes round trip', () => {
  const p = sample(), snapshot = structuredClone(p), global = structuredClone(LIBRARY)
  const text = serializeProject(p), restored = parseProject(text)
  assert.deepEqual(restored, p)
  assert.equal(serializeProject(restored), text)
  assert.ok(restored.assets[0].item.positions instanceof Float32Array)
  assert.ok(restored.assets[1].item.indices instanceof Uint32Array)
  assert.deepEqual(new Uint8Array(restored.assets[0].item.positions.buffer), new Uint8Array(p.assets[0].item.positions.buffer))
  restored.tile.props[0].id = 'separate'; restored.assets[0].item.indices.fill(0)
  assert.deepEqual(p, snapshot); assert.deepEqual(LIBRARY, global)
})
test('builtin-only older editable Tile can omit optional surface settings', () => {
  const p: TileProject = {tile: structuredClone(initialTile), assets: []}
  delete p.tile.seed; delete p.tile.wallStyle; delete p.tile.theme; delete p.tile.nozzle; delete p.tile.wear
  assert.deepEqual(parseProject(serializeProject(p)), p)
})
test('reject malformed envelope, tile, placement, mesh, version and references', () => {
  const source = serializeProject(sample())
  for (const corrupt of [
    (p: any) => p.version++, (p: any) => p.format = 'STL', (p: any) => p.tile.wear = null,
    (p: any) => p.tile.seed = -1, (p: any) => p.tile.turn = 0.1, (p: any) => p.tile.boards = 1,
    (p: any) => p.tile.nozzle = 'wrong', (p: any) => p.tile.size = 1e9,
    (p: any) => p.tile.props[0].zone = 'anywhere', (p: any) => p.tile.props[1].id = p.tile.props[0].id,
    (p: any) => p.assets.shift(), (p: any) => p.assets.push(p.assets[0]),
    (p: any) => p.assets[0].kind = 'crates', (p: any) => p.tile.props[0].kind = '__proto__',
    (p: any) => p.assets[0].def.width = -1, (p: any) => p.assets[0].def.allowedZones = [],
    (p: any) => p.assets[0].item.indices = '!'.repeat(16),
    (p: any) => p.assets[0].item.positions = 'AAAA', (p: any) => p.assets[0].item.positions = '/'.repeat(16),
    (p: any) => p.assets[0].item.indices = '/'.repeat(16),
    (p: any) => p.assets[0].item.groups[0].count = 4, (p: any) => p.assets[0].item.groups[1].start = 3,
    (p: any) => p.assets[0].item.groups.pop(), (p: any) => p.assets[0].item.groups[0].finish = 'other',
  ]) { const p = JSON.parse(source); corrupt(p); assert.throws(() => parseProject(JSON.stringify(p)), /Invalid Trenchworks project/, String(corrupt)) }
  assert.throws(() => parseProject('{'))
})
test('enforce file, asset, placement and stream budgets before recovery', () => {
  assert.throws(() => parseProject(' '.repeat(MAX_PROJECT_BYTES + 1)), /size limit/)
  const source = serializeProject(sample())
  for (const change of [(p: any) => p.assets = Array(129).fill(null),
    (p: any) => p.tile.props = Array(1025).fill(null),
    (p: any) => p.assets[0].item.indices = 'A'.repeat((540000 + 3) * 16 / 3)]) {
    const p = JSON.parse(source); change(p); assert.throws(() => parseProject(JSON.stringify(p)), /Invalid Trenchworks project/)
  }
})
test('reject invalid in-memory data before serialization; no mutation on failure', () => {
  const p = sample()
  p.assets[0].item.positions[1] = Infinity
  const bad = structuredClone(p)
  assert.throws(() => serializeProject(p), /coordinate/)
  assert.deepEqual(p, bad)
  p.assets = []; assert.throws(() => serializeProject(p), /missing asset/)
})

test('round-trip the actual Manifold STL importer, including extension-only and control-character filenames', async () => {
  const [{default: Module}, {binaryStl}, {importProp}, {importedMeshes}] = await Promise.all([
    import('manifold-3d'), import('../src/geometry/binaryStl'), import('../src/geometry/importProp'), import('../src/geometry/buildTile'),
  ])
  const api = await Module()
  api.setup()
  const solid = api.Manifold.cube([3, 4, 5])
  try {
    const cube = solid.getMesh()
    const stl = binaryStl({positions: cube.vertProperties, indices: cube.triVerts, groups: []})
    for (const [name, label] of [['.stl', ''], ['débris\n\t01.stl', 'débris\n\t01']]) {
      const a = await importProp(api, stl, {name, zone: 'TRENCH_WALL', face: '+Z', sizeMm: 256})
      try {
        assert.match(a.kind, /^import-/)
        assert.equal(a.def.label, label)
        const encoded = serializeProject({tile: structuredClone(initialTile), assets: [{...a, kind: a.kind as ProjectAsset['kind']}]})
        assert.deepEqual(parseProject(encoded).assets, [a])
      } finally {
        // The importer registers its result; leave the shared registry as we found it.
        importedMeshes.delete(a.kind); delete LIBRARY[a.kind]
      }
    }
  } finally { solid.delete() }
})

test('labels are bounded text, while identifiers still reject control characters', () => {
  const p = sample()
  p.assets[0].def.label = 'a'.repeat(1025)
  assert.throws(() => serializeProject(p), /label/)
  p.assets[0].def.label = ''
  p.tile.props[0].id = 'id\n'
  assert.throws(() => serializeProject(p), /prop id/)
})
