import assert from 'node:assert/strict'
import test from 'node:test'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { DENSE_BYTES, DENSE_FACES, preflight, scan } from '../src/foundry/dense'
import { bundle, envelope, job } from '../src/field/io'
import { empty, line, repeat, rotate, toWorkshop, validate, checkBudget } from '../src/field/model'
import { bounds, decode } from '../src/foundry/mesh'
import { ingest, unpack, type Library } from '../src/foundry/library'
import { resolveParts } from '../src/foundry/scene'

const input = await readFile('examples/iron-foundry/ruin-and-pier.stl')
const blob = new Blob([Uint8Array.from(input)])
const { asset, mesh } = await ingest('ruin.stl', blob)
const part = { asset: asset.id, id: 'a', x: 55, y: -31, z: 7, scale: 2, angle: 90 }
const signal = new AbortController().signal
const scanFile = (file: Blob) => scan(file, 'reference.stl', signal, () => {})
test('Dense pass measures original bytes, including distant shells. Parallel jobs are independent.', async () => {
  const copy = Uint8Array.from(input),
    d = new DataView(copy.buffer)
  d.setFloat32(96, 820.5, true)
  const [a, b] = await Promise.all([scanFile(blob), scanFile(new Blob([copy]))])
  assert.equal(a.meta.hash, createHash('sha256').update(input).digest('hex'))
  assert.notEqual(a.meta.hash, b.meta.hash)
  assert.equal(b.meta.high[0], 820.5)
  assert.deepEqual(a.meta.low, bounds(mesh).low)
  assert.equal(a.meta.facets, mesh.indices.length / 3)
  assert.ok(a.preview.indices.length <= 300000)
  assert.ok(!('solid' in a.meta))
  assert.throws(() => validate({ ...empty(), items: [{ ...part, asset: a.meta.hash }] }))
  assert.throws(() => toWorkshop([part], new Map()), /Missing/)
})
test('Length, format and nonfinite coordinates fail before retention', async () => {
  await assert.rejects(scanFile(blob.slice(0, -1)), /length/)
  await assert.rejects(
    scan(blob, 'file.glb', signal, () => {}),
    /binary STL/,
  )
  for (const v of [NaN, Infinity, -Infinity]) {
    const copy = Uint8Array.from(input)
    new DataView(copy.buffer).setFloat32(96, v, true)
    await assert.rejects(scanFile(new Blob([copy])), /Non-finite/)
  }
  const header = new Uint8Array(84)
  new DataView(header.buffer).setUint32(80, DENSE_FACES + 1, true)
  await assert.rejects(preflight({ size: DENSE_BYTES + 1 } as Blob), /256/)
  await assert.rejects(
    preflight({ size: 84 + 50 * (DENSE_FACES + 1), slice: () => new Blob([header]) } as Blob),
    /5,000,000/,
  )
})
test('Cancel during a block and ignore stale progress from a terminated worker', async () => {
  const c = new AbortController(),
    p: number[] = []
  await assert.rejects(
    scan(blob, 'test.stl', c.signal, (n) => {
      p.push(n)
      c.abort()
    }),
    /abort/i,
  )
  assert.equal(p.length, 1)
  const mock = { terminate() {}, postMessage() {}, onmessage: (_: unknown) => {} }
  const prior = globalThis.Worker
  try {
    Object.assign(globalThis, {
      Worker: class {
        constructor() {
          return mock
        }
      },
    })
    const abort = new AbortController()
    const pending = job({ kind: 'scan', blob, name: 'test.stl' }, abort.signal, (n) => p.push(n))
    abort.abort()
    mock.onmessage({ data: { progress: 88 } })
    await assert.rejects(pending, /abort/i)
    assert.equal(p.length, 1)
  } finally {
    globalThis.Worker = prior
  }
})
test('Arrays, runs and group rotation preserve geometry, limits and off-origin placement', () => {
  const items = [part, ...repeat([part], 20, 20, 10, 15)]
  assert.equal(items.length, 400)
  assert.equal(new Set(items.map((n) => n.id)).size, 400)
  assert.equal(
    checkBudget({ ...empty(), items }, new Map([[asset.id, mesh]])),
    400 * asset.report.triangles,
  )
  assert.throws(() => repeat([part], 2049, 1, 1, 0))
  assert.throws(() => repeat([part], 2, 1, 0, 0))
  assert.throws(() => validate({ ...empty(), items: [part, part] }))
  assert.throws(() => validate({ ...empty(), items: [{ ...part, x: NaN }] }))
  const r = rotate(items.slice(0, 2), 90)
  assert.ok(Math.abs(r[1].y - r[0].y - 10) < 1e-6)
  const l = line(part, [0, 0], [0, 400], 50, -90)
  assert.equal(l.length, 9)
  assert.equal(l[8].angle, 0)
  assert.equal(l[8].y, 400)
  assert.throws(() => line(part, [0, 0], [1, 1], 0, 0))
  const s = toWorkshop([part], new Map([[asset.id, asset]]))
  const b = bounds(resolveParts(s, new Map([[asset.id, mesh]]))[0].mesh)
  assert.ok(Math.abs((b.high[0] + b.low[0]) / 2 - part.x) < 0.001)
  assert.ok(Math.abs((b.high[1] + b.low[1]) / 2 - part.y) < 0.001)
  assert.equal(b.low[2], part.z)
})
test('Portable fields preserve exact v1 asset bytes once across many copies', async () => {
  const field = { ...empty(), items: repeat([part], 13, 13, 25, 25) }
  const data = await bundle({ file: async () => blob } as unknown as Library, field, [asset])
  const { field: f, archive } = await envelope(data)
  assert.deepEqual(f, field)
  const { entries } = await unpack(archive)
  assert.equal(entries.length, 1)
  assert.deepEqual(Buffer.from(await entries[0].blob.arrayBuffer()), input)
  await assert.rejects(unpack(archive.slice(0, -1)))
  await assert.rejects(envelope(blob))
  await assert.rejects(decode('bad.stl', new ArrayBuffer(0)))
})
