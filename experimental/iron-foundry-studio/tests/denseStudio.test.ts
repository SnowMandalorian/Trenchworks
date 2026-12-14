import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import Module from 'manifold-3d'
import { scan } from '../dense-kernel/dense'
import { editDense, planesFor } from '../dense-kernel/denseEdit'
import { sourceOp, workingCopy } from '../denseScreen'
import { runDense, type DenseAction } from '../denseRun'

// Purely synthetic 10 mm box, deliberately offset from Z=0.
function box() {
  const data = new ArrayBuffer(84 + 50 * 12)
  const v = new DataView(data)
  const indices = [0,2,1,1,2,3, 4,5,6,5,7,6, 0,1,4,1,5,4,
                   2,6,3,3,6,7, 0,4,2,2,4,6, 1,3,5,3,7,5]
  v.setUint32(80,12,true)
  for (let i = 0; i < 36; i++) {
    for (let j = 0; j < 3; j++) {
      const coordinate = ((indices[i] >> j) & 1) * 10 + (j === 2 ? 10 : 0)
      v.setFloat32(96 + Math.floor(i / 3) * 50 + i % 3 * 12 + 4 * j, coordinate, true)
    }
  }
  return new File([data], 'synthetic.stl')
}
const hash = async (b: Blob) => createHash('sha256').update(new Uint8Array(await b.arrayBuffer())).digest('hex')
async function fixture() {
  const api = await Module()
  api.setup()
  const file = box()
  const signal = new AbortController().signal
  const { meta: source } = await scan(file, file.name, signal, () => {})
  const execute = (action: DenseAction) => editDense({ file, source, op: sourceOp(action, source) },
    (...args) => api.triangulate(...args), signal, () => {})
  return { source, file, execute }
}

test('local cut in both directions and Z band crop preserve the original and verify returned bytes', async () => {
  const { source, file, execute } = await fixture()
  const original = await hash(file)
  for (const [action, min, max] of [
    [{ kind: 'cut', z: 14, keep: 'above' }, 14, 20],
    [{ kind: 'cut', z: 14, keep: 'below' }, 10, 14],
    [{ kind: 'crop', z: 11.125, maxZ: 17.75 }, 11.125, 17.75],
  ] as const) {
    const edit = await execute(action)
    const checked = workingCopy(source, edit)
    assert.deepEqual(checked.bounds, { min: [0, 0, min], max: [10, 10, max] })
    assert.equal(checked.sha256, await hash(checked.file))
    assert.equal(checked.sourceSha256, original)
    assert.equal(checked.facets * 50 + 84, checked.file.size)
    assert.equal(await hash(file), original)
  }
})
test('Studio fails closed on altered receipts, missing caps, non-local operation or abort', async () => {
  const { source, file, execute } = await fixture()
  const edit = await execute({ kind: 'cut', z: 14, keep: 'below' })
  for (const field of [{ shells: 2 }, { voids: 1 }, { hash: 'changed' }, { retainedHash: 'changed' }]) {
    const changed = structuredClone(edit)
    Object.assign(changed.receipt.output, field)
    assert.throws(() => workingCopy(source, changed))
  }
  edit.receipt.steps[0].capFaces = 0
  assert.throws(() => workingCopy(source, edit), /cap/)
  assert.throws(() => sourceOp({ kind: 'join' } as unknown as DenseAction, source), /limited/)
  assert.throws(() => planesFor(sourceOp({kind:'crop', z:14, maxZ:13},source),source), /width/)
  await assert.rejects(runDense(file, {kind:'cut', z:14, keep:'above'}, AbortSignal.abort()), {name: 'AbortError'})
})
