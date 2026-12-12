import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { DENSE_BYTES, DENSE_FACES, preflight, scan } from '../src/foundry/dense'
import { decode, MAX_BYTES, MAX_FACES } from '../src/foundry/mesh'

function binary(count: number) {
  const bytes = new Uint8Array(84 + 50 * count)
  const data = new DataView(bytes.buffer)
  bytes.set(new TextEncoder().encode('solid is legal in a binary header'))
  data.setUint32(80, count, true)
  for (let i = 0; i < count; i++) {
    const start = 84 + i * 50
    data.setFloat32(start + 8, 1, true)
    data.setFloat32(start + 24, 5, true)
    data.setFloat32(start + 40, 4, true)
    data.setUint16(start + 48, 0xcafe, true)
  }
  return bytes
}
const inspect = (b: Blob) => scan(b, 'source.STL', new AbortController().signal, () => {})

test('Dense source hash includes arbitrary header and attribute bytes, bounds include last vertex', async () => {
  const bytes = binary(32769)
  new DataView(bytes.buffer).setFloat32(bytes.length - 6, -21, true)
  const blob = new Blob([bytes])
  const calls: number[] = []
  // Fail if either pass asks for a monolithic array or overreads a block.
  const restricted = {
    size: blob.size,
    slice(start: number, end: number) {
      calls.push(end - start)
      assert.ok(end <= blob.size && end - start <= 819200)
      return blob.slice(start, end)
    },
  } as Blob
  const progress: number[] = []
  const { meta, preview } = await scan(restricted, 'solid.stl', new AbortController().signal, (n) =>
    progress.push(n),
  )
  assert.equal(meta.hash, createHash('sha256').update(bytes).digest('hex'))
  assert.equal(meta.facets, 32769)
  assert.deepEqual(meta.low, [0, 0, -21])
  assert.deepEqual(meta.high, [5, 4, 0])
  assert.deepEqual(calls, [84, 819200, 819200, 50, 819200, 819200, 50])
  assert.equal(progress.at(-1), 100)
  assert.deepEqual(
    progress,
    [...new Set(progress)].sort((a, b) => a - b),
  )
  assert.equal(preview.indices.length, 6)
  assert.ok(!('solid' in meta))
})
test('Binary declared length, zero facets, ASCII, GLB and nonfinite normals or vertices are rejected', async () => {
  const bytes = binary(2)
  for (const b of [
    new Blob([bytes.slice(0, -1)]),
    new Blob([bytes, new Uint8Array(1)]),
    new Blob([binary(0)]),
    new Blob(['solid a\nendsolid a']),
  ])
    await assert.rejects(inspect(b), /binary STL/)
  await assert.rejects(
    scan(new Blob([bytes]), 'part.glb', new AbortController().signal, () => {}),
    /binary STL only/,
  )
  for (const v of [NaN, Infinity, -Infinity])
    for (const offset of [134, 178]) {
      const bad = bytes.slice()
      new DataView(bad.buffer).setFloat32(offset, v, true)
      await assert.rejects(inspect(new Blob([bad])), /Non-finite .*facet 2/)
    }
})
test('Independent byte and face ceilings and unchanged normal gates', async () => {
  assert.equal(DENSE_FACES, 5_000_000)
  assert.equal(DENSE_BYTES, 268435456)
  const header = (faces: number, size = 84 + faces * 50) => {
    const b = new Uint8Array(84)
    new DataView(b.buffer).setUint32(80, faces, true)
    return { size, slice: () => new Blob([b]) } as Blob
  }
  assert.equal((await preflight(header(DENSE_FACES))).count, DENSE_FACES)
  await assert.rejects(preflight(header(DENSE_FACES + 1)), /5,000,000/)
  await assert.rejects(preflight(header(1, DENSE_BYTES + 1)), /256 MiB/)
  await assert.rejects(preflight(header(1, DENSE_BYTES)), /length/)
  assert.equal(MAX_BYTES, 24 * 1024 ** 2)
  assert.equal(MAX_FACES, 250000)
  const bytes = binary(MAX_FACES + 1)
  await assert.rejects(decode('ordinary.stl', bytes.buffer), /budget/)
  await assert.rejects(decode('ordinary.stl', new ArrayBuffer(MAX_BYTES + 1)), /24 MiB/)
  const { preview } = await inspect(new Blob([bytes]))
  assert.equal(preview.indices.length, 3)
  assert.ok(preview.positions.byteLength <= 88 ** 3 * 12)
})
test('Bounded preview survives distant tiny shells and reservoir overflow', async () => {
  const bytes = binary(2)
  const view = new DataView(bytes.buffer)
  for (let j = 0; j < 3; j++) view.setFloat32(146 + j * 12, 1e6 + j, true)
  const { meta, preview } = await inspect(new Blob([bytes]))
  assert.equal(meta.high[0], 1000002)
  assert.equal(preview.indices.length, 3)
  const many = binary(106000),
    data = new DataView(many.buffer)
  for (let i = 0; i < 106000; i++) {
    const offset = 96 + i * 50
    data.setFloat32(offset, i % 80, true)
    data.setFloat32(offset + 4, Math.floor(i / 80) % 80, true)
    data.setFloat32(offset + 8, 1 + Math.floor(i / 6400), true)
  }
  const result = await inspect(new Blob([many]))
  assert.equal(result.preview.indices.length, 300000)
  for (const i of result.preview.indices) assert.ok(i * 3 < result.preview.positions.length)
})
test('Cancellation during either pass leaves an immediate independent retry', async () => {
  const file = new Blob([binary(20000)])
  for (const threshold of [0, 50]) {
    const ctrl = new AbortController()
    await assert.rejects(
      scan(file, 'part.stl', ctrl.signal, (n) => {
        if (n > threshold) ctrl.abort()
      }),
      /abort/i,
    )
  }
  const [a, b] = await Promise.all([inspect(file), inspect(new Blob([binary(1)]))])
  assert.equal(a.meta.facets, 20000)
  assert.notEqual(a.meta.hash, b.meta.hash)
})
