import { test } from 'node:test'
import assert from 'node:assert/strict'
import Module from 'manifold-3d'
import { unzipSync } from 'fflate'
import { buildTile } from '../src/geometry/buildTile'
import { binaryStl, verifyStl } from '../src/geometry/binaryStl'
import {
  initialTile, NOZZLE_SPECS, MAGNET_SOCKET_DIAMETER_MM, MIN_FEATURE_MM,
  HYBRID_LOCATOR_DEPTH_MM, HYBRID_LOCATOR_CLEARANCE_MM, type Tile,
} from '../src/geometry/profile'
import { TileTerrainField } from '../src/geometry/terrain'
import { hybridZip } from '../src/geometry/hybrid'

const api = await Module()
api.setup()
const tile = { ...initialTile, boards: false, wear: 1, seed: 55 }

test('seed 55: deterministic full wear leaves the outer border flat', () => {
  const a = new TileTerrainField(tile), b = new TileTerrainField(tile)
  let hasRelief = false
  for (let x = -60; x <= 60; x++) {
    for (let y = -60; y <= 60; y++) {
      const z = a.displacement(x, y, 4, 0.6)
      assert.equal(z, b.displacement(x, y, 4, 0.6))
      if (Math.max(Math.abs(x), Math.abs(y)) >= 55) assert.equal(z, 0)
      else if (z !== 0) hasRelief = true
      assert.ok(4 + z - 0.6 >= 1.6 - 1e-12, 'floor budget including locator recess')
    }
  }
  assert.ok(hasRelief)
})

test('seed 55: exposed worn floor exports as fused and split watertight STLs', () => {
  const fused = binaryStl(buildTile(api, tile))
  assert.ok(verifyStl(fused) > 10)
  const files = unzipSync(new Uint8Array(hybridZip(api, tile, 'seed55')))
  assert.deepEqual(Object.keys(files).sort(), ['seed55_base_04mm.stl', 'seed55_props_02mm.stl'])
  for (const data of Object.values(files)) {
    const copy = Uint8Array.from(data)
    assert.ok(verifyStl(copy.buffer) > 10)
  }
})

test('seed 294: the timber cutter leaves a printable wall–floor join at each quarter-turn', () => {
  const junction: Tile = {
    ...initialTile, shape: 'T-Junction', size: 131, width: 70, height: 37,
    nozzle: '0.2mm', seed: 294, wear: 0.4, wallStyle: 'Timber revetment',
    boards: false, step: true, props: [],
  }
  for (const turn of [0, 1, 2, 3]) {
    // binaryStl validates the serialized float32 faces, winding and connectivity.
    assert.doesNotThrow(() => binaryStl(buildTile(api, { ...junction, turn })), `turn ${turn}`)
  }
})

test('nozzle and miniature print tolerances match the project spec', () => {
  assert.deepEqual(NOZZLE_SPECS, {
    '0.4mm': {
      minGrooveMm: 0.7, maxDisplacementMm: 2.2, plankGapMm: 0.8,
      corrugationAmplitudeMm: 1.0, corrugationPitchMm: 6.5,
      minPostWidthMm: 2.0, generalClearancePerSideMm: 0.15,
    },
    '0.2mm': {
      minGrooveMm: 0.35, maxDisplacementMm: 2.2, plankGapMm: 0.4,
      corrugationAmplitudeMm: 0.7, corrugationPitchMm: 4.5,
      minPostWidthMm: 1.0, generalClearancePerSideMm: 0.10,
    },
  })
  assert.equal(MAGNET_SOCKET_DIAMETER_MM, 6.3)
  assert.equal(MIN_FEATURE_MM, 1.6)
  assert.equal(HYBRID_LOCATOR_DEPTH_MM, 0.6)
  assert.equal(HYBRID_LOCATOR_CLEARANCE_MM, 0.15)
})

test('high-wear floor retains a flat prop seat and the designed hybrid recess', () => {
  const withFloorProp: Tile = { ...tile, props: [
    {kind:'crates', zone:'TRENCH_FLOOR', id:'seat-fixture', x:0, y:0, z:4, q:0},
  ] }
  const {positions, indices} = buildTile(api, withFloorProp, 'base')
  // Intersect a vertical ray with the STL's triangles in Z-up space.
  function surface(x: number, y: number) {
    let top = -Infinity
    for (let i = 0; i < indices.length; i += 3) {
      const a = 3 * indices[i], b = 3 * indices[i + 1], c = 3 * indices[i + 2]
      const dx = x - positions[a], dy = y - positions[a + 1]
      const ux = positions[b] - positions[a], uy = positions[b + 1] - positions[a + 1]
      const vx = positions[c] - positions[a], vy = positions[c + 1] - positions[a + 1]
      const det = ux * vy - uy * vx
      if (Math.abs(det) < 1e-9) continue
      const u = (dx * vy - dy * vx) / det, v = (ux * dy - uy * dx) / det
      if (u < -1e-8 || v < -1e-8 || u + v > 1 + 1e-8) continue
      const z = positions[a + 2] + u * (positions[b + 2] - positions[a + 2]) +
        v * (positions[c + 2] - positions[a + 2])
      top = Math.max(top, z)
    }
    return top
  }
  for (const [x, y] of [[0, 0], [1, 1]]) assert.ok(Math.abs(surface(x, y) - 3.4) < 0.001)
  for (const [x, y] of [[9, 1], [0, 7]]) assert.ok(Math.abs(surface(x, y) - 4) < 0.001)
  assert.ok(Math.abs(surface(12, 0) - 4) > 0.1, 'relief remains away from the seat')
})
