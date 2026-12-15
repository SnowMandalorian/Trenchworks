import assert from 'node:assert/strict'
import { test } from 'node:test'
import Module from 'manifold-3d'
import { Builder, extract } from '../../../src/geometry/buildTile'
import { encodeMesh } from '../../../src/geometry/binaryStl'
import { binaryCount, type GeometryPart, type GeometryRequest } from '../geometryContract'
import { executeGeometry } from '../geometryCore'
import { readSource } from '../geometryTopology'
import { crossings, FaceTree, SurfaceCheckError } from '../intersections'
import { sphereFixture } from './workingCopyFixture'

const api = await Module()
api.setup()
const posed = (bytes: ArrayBuffer): GeometryPart =>
  ({ position: [10, 10, 10], rotation: 0, scale: 1, mirror: false, bytes })
const run = (part: GeometryPart, op: Omit<GeometryRequest, 'parts'>) =>
  executeGeometry(api, { ...op, parts: [part] })
const crossing = (e: unknown) => e instanceof SurfaceCheckError && e.reason === 'crossing'

test('all ordinary edit downloads reject retained folds; discard the fold or explicitly repair it instead', async () => {
  const folded = posed(sphereFixture(api, true)), clean = posed(sphereFixture(api, false))
  const before = folded.bytes.slice(0)
  assert.equal(crossings(await readSource(folded.bytes)).length, 5)
  for (const op of [
    { kind: 'export' },
    { kind: 'cut', keep: 'above', z: 10.125 },
    { kind: 'crop', z: 9.9, maxZ: 21 },
    { kind: 'flatten', z: 10.125 },
  ] as const) {
    await assert.rejects(run(folded, op), crossing)
    const bytes = await run(clean, op)
    assert.deepEqual(crossings(await readSource(bytes)), [])
  }
  const bottom = { kind: 'cut', keep: 'below', z: 10.125 } as const
  assert.deepEqual(await run(folded, bottom), await run(clean, bottom))
  assert.deepEqual(crossings(await readSource(await run(folded, { kind: 'mend' }))), [])
  assert.deepEqual(folded.bytes, before)
})

test('winding correction may not pass through crossing surfaces', async () => {
  const part = posed(sphereFixture(api, true, true))
  const before = part.bytes.slice(0)
  await assert.rejects(run(part, { kind: 'repair' }), crossing)
  assert.deepEqual(part.bytes, before)
  const good = await run(posed(sphereFixture(api, false, true)), { kind: 'repair' })
  assert.deepEqual(crossings(await readSource(good)), [])
})

test('the same retained fold fails both above and below the old 600-face threshold', async () => {
  const clean = posed(sphereFixture(api, false, false, 44))
  const folded = posed(sphereFixture(api, true, false, 44))
  for (const [z, faces] of [[11.42, 606], [11.43, 598]]) {
    const op = { kind: 'cut', z, keep: 'above' } as const
    assert.equal(binaryCount(await run(clean, op)), faces)
    await assert.rejects(run(folded, op), crossing)
  }
})

test('a crossing scan that cannot finish must not yield bytes or poison a retry', async t => {
  const part = posed(sphereFixture(api, false))
  const op = { kind: 'flatten', z: 10.125 } as const
  // Force the same failure the real 60M-pair guard throws. Avoid a huge
  // quadratic fixture and verify it occurs on the actual output readback.
  const limited = t.mock.method(FaceTree.prototype, 'query', function (this: FaceTree) {
    assert.equal(this.order.length, 1206)
    throw new SurfaceCheckError('incomplete', 'Surface check incomplete.')
  })
  await assert.rejects(run(part, op), x => x instanceof SurfaceCheckError && x.reason === 'incomplete')
  assert.equal(limited.mock.callCount(), 1)
  limited.mock.restore()
  assert.equal(binaryCount(await run(part, op)), 1206)
})

test('a sealed cavity is exportable; trim declines without diagnosing it as loose parts', async () => {
  const b = new Builder(api)
  try {
    const shell = b.keep(b.box(0, 0, 0, 10, 10, 10).subtract(b.box(2, 2, 2, 6, 6, 6)))
    const part = posed(encodeMesh(extract(shell, b)))
    assert.equal(binaryCount(await run(part, { kind: 'export' })), 24)
    for (const kind of ['cut', 'crop', 'flatten'] as const)
      await assert.rejects(run(part, { kind, z: 15, maxZ: 18 }), /sealed cavities or loose pieces/)
  } finally {
    b.release()
  }
})
