import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { scan } from '../../../src/foundry/dense'
import { empty } from '../../../src/field/model'
import { bake, type Master } from './bake'
import { expand, previewOf, recipe, restore, save, sourceId, type Layout } from './model'

const data = await readFile(
  new URL('../../../examples/iron-foundry/ruin-and-pier.stl', import.meta.url),
)
const file = new Blob([data])
const { meta, preview } = await scan(file, 'source.stl', new AbortController().signal, () => {})
const id = sourceId(meta)
const db = new Map([[id, meta]])
const master: Master = { kind: 'original', file, meta }
const placement = {
  asset: id,
  id: 'A',
  x: 12,
  y: -21,
  z: 2,
  scale: 1.25,
  mirrorX: true,
  angle: 90,
  group: 'g',
}
const scene: Layout = { ...empty(), items: [placement, { ...placement, id: 'B', x: 88 }] }
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex')

test('Roundtrip keeps identities and groups, never serializes geometry', () => {
  const s = save(scene, db)
  assert.deepEqual(restore(s, db), scene)
  assert.deepEqual(expand(scene, ['B']), ['A', 'B'])
  assert(!s.includes('positions') && !s.includes('matrix'))
  assert.throws(() => restore(s, new Map()), /Missing original/)
  assert.throws(() => restore(s.replace('"mm"', '"cm"'), db), /Unknown/)
  assert.throws(() => restore(s.replace('1.25', '0'), db), /Invalid/)
  assert.throws(() => restore(s.replace('"B"', '"A"'), db), /Invalid/)
})

test('Display pivot and reflection agree with the original-space recipe', () => {
  const mirrored = previewOf(meta, preview, true)
  assert.equal(mirrored.indices[2], preview.indices[1])
  assert.equal(mirrored.indices[1], preview.indices[2])
  const a = recipe(placement, meta).operations[0].matrix
  for (let j = 0; j < preview.positions.length; j += 3) {
    const [x, y, z] = preview.positions.slice(j, j + 3)
    const [mx, my, mz] = mirrored.positions.slice(j, j + 3)
    assert(Math.abs(a[0] * x + a[1] * y + a[3] - (12 - 1.25 * my)) < 1e-4)
    assert(Math.abs(a[4] * x + a[5] * y + a[7] - (-21 + 1.25 * mx)) < 1e-4)
    assert(Math.abs(a[10] * z + a[11] - (2 + 1.25 * mz)) < 1e-4)
  }
})

test('Baking preserves every facet, source hash, and mirror winding', async () => {
  const { output, receipt } = await bake({ master, placement })
  const bytes = Buffer.from(await output.arrayBuffer())
  assert.equal(bytes.length, data.length)
  assert.equal(bytes.readUInt32LE(80), meta.facets)
  assert.equal(sha(bytes), receipt.sha256)
  assert.equal(sha(data), receipt.recipe.sourceSha256)
  assert.equal(receipt.status, 'unqualified')
  assert.equal(receipt.merged, false)
  const a = receipt.recipe.operations[0].matrix
  for (let j = 84; j < data.length; j += 50) {
    for (const [i, k] of [0, 2, 1].entries()) {
      const o = j + 12 + 12 * k
      const x = data.readFloatLE(o),
        y = data.readFloatLE(o + 4),
        z = data.readFloatLE(o + 8)
      for (let d = 0; d < 3; d++) {
        const t = d * 4
        assert.equal(
          bytes.readFloatLE(j + 12 + 12 * i + 4 * d),
          Math.fround(a[t] * x + a[t + 1] * y + a[t + 2] * z + a[t + 3]),
        )
      }
    }
  }
})

test('No fallback for proxy, swapped bytes, forged pivot, or bad input', async () => {
  const mock = (blob: Blob) => bake({ master: { ...master, file: blob }, placement })
  await assert.rejects(
    bake({ master: { ...master, kind: 'proxy' } as unknown as Master, placement }),
    /Original STL/,
  )
  await assert.rejects(mock(file.slice(0, -1)), /length/)
  const swapped = Buffer.from(data)
  swapped[0] ^= 1
  await assert.rejects(mock(new Blob([swapped])), /SHA-256/)
  const broken = Buffer.from(data)
  broken.writeFloatLE(NaN, 96)
  await assert.rejects(mock(new Blob([broken])), /Non-finite/)
  await assert.rejects(
    bake({ master: { ...master, meta: { ...meta, low: [-1, -2, -3] } }, placement }),
    /pivot/,
  )
  await assert.rejects(
    bake({ master, placement: { ...placement, asset: 'sha256-' + '0'.repeat(64) } }),
    /mismatch/,
  )
  await assert.rejects(bake({ master, placement: { ...placement, scale: 1e-50 } }), /collapsed/)
})

test('Independent production verifyStl accepts the reflected, grounded repository control', async () => {
  const { verifyStl } = await import('../../../src/geometry/binaryStl')
  const source = new Blob([
    await readFile(new URL('../../../examples/iron-foundry/foundry-strict.stl', import.meta.url)),
  ])
  const { meta } = await scan(source, 'control.stl', new AbortController().signal, () => {})
  const { output, receipt } = await bake({
    master: { kind: 'original', meta, file: source },
    placement: { ...placement, asset: sourceId(meta), scale: 1, x: 0, y: 0, z: 0 },
  })
  assert.deepEqual(receipt.low, [-60, -60, 0])
  assert.equal(verifyStl(await output.arrayBuffer()), 19872)
  assert.equal(receipt.status, 'unqualified')
})
