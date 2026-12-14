import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { scanFile } from '../asset-worker'
import { inspectAsset } from '../assets'

const coordinates = [1, -2, 3, 4, 0, -1, 3, 7, 8]
const bounds = { min: [1, -2, -1], max: [4, 7, 8] }
const file = (data: BlobPart) => new File([data], 'test.stl')
const read = (data: BlobPart) => scanFile(file(data), () => {})
const ascii = [
  'solid cube', 'facet normal 0 0 1', 'outer loop',
  'vertex 1 -2 3', 'vertex 4 0 -1', 'vertex 3 7 8e0',
  'endloop', 'endfacet', 'endsolid cube',
].join('\r\n')
function binary(count = 1) {
  const data = new ArrayBuffer(84 + count * 50)
  new Uint8Array(data).set(new TextEncoder().encode('solid binary'))
  const view = new DataView(data)
  view.setUint32(80, count, true)
  for (let i = 0; i < count; i++) {
    for (let j = 0; j < 9; j++) view.setFloat32(96 + 50 * i + 4 * j, coordinates[j], true)
  }
  return data
}
test('binary even with solid header, ASCII including BOM and CRLF: source bytes and Z-up coordinates retained', async () => {
  for (const bytes of [binary(), new TextEncoder().encode('\uFEFF' + ascii).buffer]) {
    const asset = await read(bytes)
    assert.equal(asset.name, 'test.stl')
    assert.equal(asset.triangles, 1)
    assert.deepEqual(asset.bounds, bounds)
    assert.deepEqual([...asset.preview], coordinates)
    assert.deepEqual(asset.bytes, bytes)
    assert.equal(asset.hash, createHash('sha256').update(new Uint8Array(bytes)).digest('hex'))
  }
})
test('multiple ASCII solids across decoder chunks', async () => {
  const result = await read((ascii + '\n').repeat(1024))
  assert.equal(result.triangles, 1024)
  assert.equal(result.preview.length, 9 * 1024)
})
test('rejects incomplete, trailing, corrupt, empty or nonfinite geometry', async () => {
  for (const data of [
    '', binary(0), binary().slice(0, -1), new ArrayBuffer(135),
    ascii.replace('endfacet', ''), ascii.replace('endsolid cube', ''),
    ascii.replace('vertex 4', 'vertex 4e90'), ascii.replace('vertex 4', 'vertex NaN'),
    ascii.replace('vertex 3 7 8e0', 'vertex 3 7'), ascii + '\nJUNK',
  ]) await assert.rejects(read(data))
  for (const offset of [84, 96]) {
    const bytes = binary()
    new DataView(bytes).setFloat32(offset, Infinity, true)
    await assert.rejects(read(bytes), /Non-finite/)
  }
})
test('source bounds and validation include unsampled faces, and samples repeat', async () => {
  const bytes = binary(120508)
  const view = new DataView(bytes)
  view.setFloat32(96 + 120507 * 50, 900, true)
  const a = await read(bytes)
  assert.equal(a.triangles, 120508)
  assert.equal(a.preview.length, 120000 * 9)
  assert.equal(a.bounds.max[0], 900)
  assert.equal(a.preview.includes(900), false)
  assert.deepEqual((await read(bytes)).preview, a.preview)
  view.setFloat32(96 + 120507 * 50, NaN, true)
  await assert.rejects(read(bytes), /Non-finite/)
})
test('an already aborted import starts no worker; byte cap enforced before file read', async () => {
  await assert.rejects(inspectAsset(file(ascii), undefined, AbortSignal.abort()), { name: 'AbortError' })
  await assert.rejects(scanFile({ size: 256 * 1024 * 1024 + 1 } as File, () => {}), /256 MiB/)
})
