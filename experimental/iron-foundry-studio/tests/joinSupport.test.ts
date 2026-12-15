import assert from 'node:assert/strict'
import { test } from 'node:test'
import Module from 'manifold-3d'
import { Builder, extract } from '../../../src/geometry/buildTile'
import { encodeMesh } from '../../../src/geometry/binaryStl'
import { type GeometryPart } from '../geometryContract'
import { executeGeometry } from '../geometryCore'
import { readSource } from '../geometryTopology'
import { overlapBound, sourceBox } from '../joinSupport'

const api = await Module()
api.setup()
const b = new Builder(api)
const box = (x: number) => encodeMesh(extract(b.box(x, 5, 1, 4, 10, 8), b))
const first = encodeMesh(extract(b.box(0, 0, 0, 10, 20, 10), b))
const touches = box(10), gap = box(10.00001), thin = box(9.99999), overlap = box(9.8), inside = box(2)
const separateOrigin = box(0)
const ledge = (d: number, h: number) => encodeMesh(extract(b.union([
  b.box(0, 0, 0, 10, 20, 10), b.box(9, 0, 0, 3, d, h),
]), b))
const step = ledge(20, 0.5), corner = ledge(2, 10)
const standard = encodeMesh(extract(b.box(0, 0, 0, 4, 10, 8), b))
const quarter = encodeMesh(extract(b.box(0, 0, 0, 10, 4, 8), b))
b.release()

const pose = (rotation: number, mirror = false, scale = 1): GeometryPart =>
  ({ position: [20, 100, 0], rotation, scale, mirror, bytes: first })
const run = (left: GeometryPart, right: GeometryPart, kind: 'join' | 'export' = 'join') =>
  executeGeometry(api, { kind, parts: [left, right] })

test('a common transform cannot turn face contact into Join or multi-export eligibility', async () => {
  // The old 30-degree case at (20, 100) incorrectly produced a 40-face STL.
  for (const angle of [0, 30, 42, 90, -112]) for (const mirror of [false, true]) {
    const left = pose(angle, mirror, mirror ? 0.8 : 1)
    for (const bytes of [touches, gap]) {
      const right = { ...left, bytes }
      await assert.rejects(run(left, right), /overlap/)
      await assert.rejects(run(right, left, 'export'), /overlap/)
    }
    const right = { ...left, bytes: overlap }
    assert.deepEqual(await run(left, right), await run(right, left))
  }
})

test('the veto preserves real overlaps, including a narrow seam and a contained solid', async () => {
  const a = pose(30)
  for (const bytes of [thin, inside]) {
    const other = { ...a, bytes }
    const result = await run(a, other)
    assert.deepEqual(result, await run(other, a, 'export'))
  }
})

test('different local origins: the relative support test reserves rounding room near the minimum', async () => {
  const left = pose(30), theta = Math.PI / 6
  const right = (dx: number): GeometryPart => ({
    ...left, bytes: separateOrigin,
    position: [20 + dx * Math.cos(theta), 100 + dx * Math.sin(theta), 0],
  })
  await assert.rejects(run(left, right(10)), /overlap/)
  await run(left, right(9.8))
  const a = sourceBox(await readSource(first), left)
  const mesh = await readSource(separateOrigin)
  // Existing minimum for the smaller 320 mm³ box: 0.000032 mm³.
  // At this depth the box volume should be about 80 * 4e-7 mm³.
  const threshold = 320 * 1e-7
  assert.ok(overlapBound(a, sourceBox(mesh, right(10 - threshold / 80))) > threshold)
  assert.ok(overlapBound(a, sourceBox(mesh, right(10))) < threshold)
})

test('interior contact is not a seam, even when a low step or side ledge overlaps the box', async () => {
  // Both parts at 30° and (20,100,0) previously produced a false 60-face Join.
  const left = { ...pose(30), bytes: step }
  const turned: GeometryPart = {
    ...pose(120), bytes: quarter,
    position: [20 + 7 * Math.sqrt(3) - 2.5, 100 + 7 + 2.5 * Math.sqrt(3), 1],
  }
  const mirrored: GeometryPart = { ...pose(42, true, 0.8), position: [70, 90, 0], bytes: corner }
  for (const [a, other] of [
    [left, { ...left, bytes: touches }],
    [left, turned],
    [mirrored, { ...mirrored, bytes: touches }],
  ]) {
    await assert.rejects(run(a, other), /overlap/)
    await assert.rejects(run(other, a, 'export'), /overlap/)
  }
  const pushed = { ...left, bytes: overlap }
  assert.deepEqual(await run(left, pushed), await run(pushed, left, 'export'))
})

test('a common pose cannot fuse exactly coplanar non-axial faces', async () => {
  const slant = async (bytes: ArrayBuffer) => {
    const mesh = await readSource(bytes), p = mesh.positions
    // Integer 3:4:5 frame: shared plane represented exactly in both sources.
    for (let i = 0; i < p.length; i += 3) {
      const x = p[i], y = p[i + 1]
      p[i] = 4 * x - 3 * y
      p[i + 1] = 3 * x + 4 * y
    }
    return encodeMesh(mesh)
  }
  const a: GeometryPart = { ...pose(30), position: [400, 650, 0], bytes: await slant(first) }
  await assert.rejects(run(a, { ...a, bytes: await slant(touches) }), /overlap/)
})

test('a reversed local origin must clear the same world volume floor', async () => {
  const a: GeometryPart = { ...pose(42), position: [-120, 30, 0], bytes: corner }
  const angle = 42 * Math.PI / 180, c = Math.cos(angle), t = Math.sin(angle)
  const other = (x: number): GeometryPart => ({
    ...pose(222), bytes: standard, position: [-120 + x * c - 15 * t, 30 + x * t + 15 * c, 1],
  })
  // A binary64 inverse can turn x=14 into 13.999999999999998.
  await assert.rejects(run(a, other(14)), /overlap/)
  await run(a, other(14 - 0.0001))
  await run(a, other(13.8))
})
