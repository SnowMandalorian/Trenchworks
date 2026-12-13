import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import Module from 'manifold-3d'
import { Builder, extract } from '../src/geometry/buildTile'
import { encodeMesh, verifyStl } from '../src/geometry/binaryStl'
import { preflight, scan } from '../src/foundry/dense'
import { editDense, planesFor, viewOnly, type DenseOp, type Triangulate } from '../src/foundry/denseEdit'
import { EDIT_FACES, EDIT_TABLE_BYTES, SolidTables } from '../src/foundry/denseSolid'

// Small, explicitly synthetic regression fixtures. Never benchmarks for artist geometry.
const api = await Module()
api.setup()
const triangulate: Triangulate = (...args) => api.triangulate(...args)
const ctrl = () => new AbortController()
const ignore = () => {}
const source = async (f: Blob) => (await scan(f, 'fixture.stl', ctrl().signal, ignore, 'editor')).meta
function cube(offset = 0, side = 10, inward = false) {
  const builder = new Builder(api)
  try {
    const mesh = extract(builder.box(offset, offset, offset, side, side, side), builder)
    if (inward) mesh.indices.reverse()
    const data = encodeMesh(mesh)
    const v = new DataView(data)
    for (let i = 84; i < data.byteLength; i += 50) v.setUint16(i + 48, 0xacf1, true)
    return new Uint8Array(data)
  } finally { builder.release() }
}
function assemble(...pieces: Uint8Array<ArrayBuffer>[]) {
  const head = new Uint8Array(84)
  new DataView(head.buffer).setUint32(80, pieces.reduce((n, p) => n + (p.length - 84) / 50, 0), true)
  return new Blob([head, ...pieces.map((p) => p.slice(84))])
}
const plane: DenseOp = { kind: 'cut', plane: { axis: 2, side: -1, mm: 4 } }
const cubeFile = assemble(cube())
async function edit(file: Blob, op = plane, tri = triangulate) {
  return editDense({ file, source: await source(file), op }, tri, ctrl().signal, ignore)
}

test('Dense edit uses original bytes, with exact interior records and independent strict gate', async () => {
  const before = await cubeFile.arrayBuffer()
  const a = await edit(cubeFile)
  const b = await edit(cubeFile)
  const { input, output, steps } = a.receipt
  assert.equal(output.hash, b.receipt.output.hash)
  assert.equal(output.hash, createHash('sha256').update(new Uint8Array(await a.file.arrayBuffer())).digest('hex'))
  assert.equal(input.retained, 2)
  assert.equal(input.retainedHash, output.retainedHash)
  assert.equal(output.volumeMm3, 400)
  assert.equal(steps[0].capMm2, 100)
  assert.equal(steps[0].crossing, 8)
  assert.equal(steps[0].capFaces, 6)
  assert.deepEqual(await cubeFile.arrayBuffer(), before)
  assert.equal(verifyStl(await a.file.arrayBuffer()), output.facets)
  const top = await edit(cubeFile, { kind: 'cut', plane: { axis: 2, side: 1, mm: 4 } })
  assert.equal(top.receipt.output.volumeMm3, 600)
  const floating = await top.file.arrayBuffer()
  assert.throws(() => verifyStl(floating), /45° print limit/)
})

test('Cuts both directions on all three axes; six-sided crop returns the expected closed volume', async () => {
  for (const axis of [0, 1, 2] as const) {
    for (const side of [-1, 1] as const) {
      const { receipt, result } = await edit(cubeFile, { kind: 'cut', plane: { axis, side, mm: 3.125 } })
      assert.equal(receipt.output.shells, 1)
      assert.equal(receipt.output.volumeMm3, side < 0 ? 312.5 : 687.5)
      assert.equal((side < 0 ? result.meta.high : result.meta.low)[axis], 3.125)
    }
  }
  const { receipt, result } = await edit(cubeFile,
    { kind: 'crop', low: [1.125, 2.125, 3.125], high: [9.25, 8.5, 7.75] })
  assert.deepEqual(result.meta.low, [1.125, 2.125, 3.125])
  assert.deepEqual(result.meta.high, [9.25, 8.5, 7.75])
  assert.equal(receipt.steps.length, 6)
  assert.equal(receipt.output.shells, 1)
  assert.ok(Math.abs(receipt.output.volumeMm3 - 8.125 * 6.375 * 4.625) < 1e-5)
})

test('Nested void, disjoint cap loops, and inward exterior are distinguished with no normal repair', async () => {
  const cavity = assemble(cube(), cube(2, 6, true))
  const a = await edit(cavity)
  assert.equal(a.receipt.input.voids, 1)
  assert.equal(a.receipt.output.voids, 0)
  assert.equal(a.receipt.output.shells, 1)
  assert.equal(a.receipt.steps[0].loops, 2)
  assert.equal(a.receipt.steps[0].capMm2, 64)
  assert.equal(a.receipt.output.volumeMm3, 328)
  const retained = await edit(cavity, { kind: 'cut', plane: { axis: 1, side: -1, mm: 9 } })
  assert.equal(retained.receipt.output.voids, 1)
  assert.equal(retained.receipt.output.volumeMm3, 684)
  await assert.rejects(edit(assemble(cube(), cube(12, 1, true))), /not enclosed/)
})

test('Open, nonmanifold, pinched, and zero-area surfaces do not become edited solids', async () => {
  const data = cube()
  await assert.rejects(edit(assemble(data.slice(0, -50))), /open edges/)
  await assert.rejects(edit(assemble(data, data)), /More than two faces/)
  await assert.rejects(edit(assemble(data, cube(10))), /pinched vertex/)
  const v = new Uint8Array(data)
  v.copyWithin(108, 96, 108)
  await assert.rejects(edit(assemble(v)), /zero-area/)
  await assert.rejects(edit(assemble(cube(0, 10, true))), /positive solid volume/)
  await assert.rejects(edit(cubeFile, plane, () => []), /Cap area|found no cap/)
})

test('An aborted edit, stale digest, or invalid box cannot publish a result; retry is independent', async () => {
  const meta = await source(cubeFile)
  const abort = ctrl()
  await assert.rejects(editDense({ file: cubeFile, source: meta, op: plane },
    triangulate, abort.signal, () => abort.abort()), /abort/i)
  await assert.rejects(editDense({ file: cubeFile, source: { ...meta, hash: 'stale' }, op: plane },
    triangulate, ctrl().signal, ignore), /SHA-256 changed/)
  assert.throws(() => planesFor({ kind: 'crop', low: [5, 0, 0], high: [5, 10, 10] }, meta), /width/)
  assert.throws(() => planesFor({ kind: 'cut', plane: { axis: 1, side: 1, mm: NaN } }, meta), /finite/)
  assert.equal((await edit(cubeFile)).receipt.output.shells, 1)
})

test('Editor streaming above five million leaves Field limits intact and enforces table budget', async () => {
  const fake = new Uint8Array(84)
  const n = 6_000_000
  new DataView(fake.buffer).setUint32(80, n, true)
  const b = { size: 84 + 50 * n, slice: () => new Blob([fake]) } as Blob
  await assert.rejects(preflight(b), /256 MiB/)
  assert.equal((await preflight(b, 'editor')).count, n)
  const meta = await source(cubeFile)
  assert.match(viewOnly({ ...meta, facets: EDIT_FACES + 1 }), /512 MiB/)
  assert.throws(() => new SolidTables(EDIT_FACES + 1), /512 MiB/)
  assert.ok(EDIT_FACES * 63 + 32 <= EDIT_TABLE_BYTES)
})
