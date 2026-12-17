import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {test} from 'node:test'
import {createLocalCategorizer, scanLocalInventory, type InventoryCandidate} from '../toyboxLocalCategorizer'

const alive = () => new AbortController().signal
const row = (id: string, size = 4): InventoryCandidate =>
  Object.freeze({id, grant: 'g', size, name: 'Synthetic.stl', relativePath: 'private-local/Synthetic.stl'})
const checksum = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const synthetic = (...bytes: number[]) => Uint8Array.of(...bytes)
const render = async (bytes: Uint8Array) => ({bytes: synthetic(bytes[0]), width: 1, height: 1})

test('bounded metadata-only scan survives an unavailable grant, without reading source bytes', async () => {
  let reads = 0
  const bridge = {
    async list() { return [{id: 'lost'}, {id: 'ok'}] },
    async scan(id: string) {
      if (id === 'lost') throw new Error('revoked')
      return {complete: true, skipped: 1, items: Array.from({length: 3_000}, (_, id) => row(String(id)))}
    },
    async read() { reads++; return synthetic() },
  }
  const result = await scanLocalInventory(bridge, alive(), 2_000)
  assert.equal(result.complete, false)
  assert.equal(result.skipped, 1)
  assert.deepEqual(result.unavailable, ['lost'])
  assert.equal(result.candidates.length, 2_000)
  assert.equal(result.candidates[0].grant, 'ok')
  assert.equal(reads, 0)
})
test('cancelled scan neither publishes partial inventory nor starts the next grant', async () => {
  const cancel = new AbortController()
  const scanned: string[] = []
  await assert.rejects(scanLocalInventory({
    async list() { return [{id: 'first'}, {id: 'second'}] },
    async scan(grant) {
      scanned.push(grant)
      cancel.abort()
      return {items: [row('a')], complete: true, skipped: 0}
    },
  }, cancel.signal), {name: 'AbortError'})
  assert.deepEqual(scanned, ['first'])
})
test('only content hashes reuse a rendered thumbnail; replacement and recipe split entries', async () => {
  const files = new Map([['a', synthetic(1, 2, 3, 4)], ['alias', synthetic(1, 2, 3, 4)]])
  const count = {reads: 0, renders: 0}
  const cat = createLocalCategorizer({async read(_, id, offset, length) {
    count.reads++
    return files.get(id)!.slice(offset, offset + length)
  }}, {isCurrent: () => true})
  const make = async (data: Uint8Array) => { count.renders++; return render(data) }
  const first = await cat.inspect(row('a'), 'recipe-1', make, alive())
  assert.equal(first.sha256, checksum(files.get('a')!))
  first.bytes[0] = 255
  const second = await cat.inspect(row('alias'), 'recipe-1', make, alive())
  assert.equal(second.bytes[0], 1)
  assert.equal(second.sha256, first.sha256)
  assert.equal(count.renders, 1)
  files.set('a', synthetic(9, 2, 3, 4))
  const changed = await cat.inspect(row('a'), 'recipe-1', make, alive())
  assert.notEqual(changed.sha256, first.sha256)
  assert.equal(changed.bytes[0], 9)
  await cat.inspect(row('alias'), 'recipe-2', make, alive())
  assert.equal(count.renders, 3)
  assert.equal(count.reads, 4)
})
test('abort/revoke during chunked reads prevents subsequent chunks and render', async () => {
  for (const action of ['abort', 'revoke'] as const) {
    const cancel = new AbortController()
    let current = true, reads = 0, renders = 0
    const cat = createLocalCategorizer({async read(_, __, offset, length) {
      reads++
      assert.equal(offset, 0)
      assert.equal(length, 1_048_576)
      if (action === 'abort') cancel.abort()
      else current = false
      return new Uint8Array(length)
    }}, {isCurrent: () => current})
    await assert.rejects(cat.inspect(row('big', 1_048_577), 'recipe', async bytes => {
      renders++
      return render(bytes)
    }, cancel.signal), action === 'abort' ? {name: 'AbortError'} : /no longer available/)
    assert.equal(reads, 1)
    assert.equal(renders, 0)
  }
})
test('revoked or cancelled asynchronous rendering cannot publish a stale cache hit', async () => {
  let current = true, calls = 0
  const cat = createLocalCategorizer({async read() { return synthetic(1, 2, 3, 4) }}, {isCurrent: () => current})
  const renderWithRevocation = async (bytes: Uint8Array) => {
    calls++
    current = false
    return render(bytes)
  }
  await assert.rejects(cat.inspect(row('a'), 'recipe', renderWithRevocation, alive()), /no longer available/)
  current = true
  await cat.inspect(row('a'), 'recipe', async bytes => { calls++; return render(bytes) }, alive())
  assert.equal(calls, 2)
})
test('selected work enforces read budget, short-read refusal and one active operation', async () => {
  let release!: (bytes: Uint8Array) => void
  let reads = 0
  const cat = createLocalCategorizer({async read() {
    reads++
    return new Promise<Uint8Array>(resolve => { release = resolve })
  }}, {maxSourceBytes: 4, isCurrent: () => true})
  await assert.rejects(cat.inspect(row('too-big', 5), 'recipe', render, alive()), /byte budget/)
  assert.equal(reads, 0)
  const pending = cat.inspect(row('a'), 'recipe', render, alive())
  await assert.rejects(cat.inspect(row('b'), 'recipe', render, alive()), /current sample/)
  release(synthetic(1, 2, 3))
  await assert.rejects(pending, /Incomplete/)
  const retry = cat.inspect(row('b'), 'recipe', render, alive())
  release(synthetic(1, 2, 3, 4))
  assert.equal((await retry).bytes[0], 1)
  assert.equal(reads, 2)
})
test('thumbnail byte cap evicts without changing content identity', async () => {
  let renders = 0
  const cat = createLocalCategorizer({async read(_, id) {
    return synthetic(id === 'a' ? 1 : 2, 2, 3, 4)
  }}, {isCurrent: () => true, thumbnailBudgetBytes: 1})
  const make = async (data: Uint8Array) => { renders++; return render(data) }
  const first = await cat.inspect(row('a'), 'recipe', make, alive())
  await cat.inspect(row('b'), 'recipe', make, alive())
  const again = await cat.inspect(row('a'), 'recipe', make, alive())
  assert.equal(renders, 3)
  assert.equal(first.sha256, again.sha256)
})
test('local results bind exactly to content, strip, recipe, question and model; only observations round trip', async () => {
  const cat = createLocalCategorizer({async read() { return synthetic(1, 2, 3, 4) }}, {isCurrent: () => true})
  const strip = await cat.inspect(row('a'), 'recipe-1', render, alive())
  const key = {...strip, questionVersion: 'questions-1', modelCode: 'local-fixture'}
  const untrusted = {questionId: 'corner', answer: 'review' as const, score: .6, fitsA1: true, path: 'private'}
  cat.rememberResult(key, [untrusted])
  assert.deepEqual(cat.getResult(key), [{questionId: 'corner', answer: 'review', score: .6}])
  const miss = [
    {sha256: '0'.repeat(64)}, {stripDigest: '0'.repeat(64)}, {renderVersion: 'recipe-2'},
    {questionVersion: 'questions-2'}, {modelCode: 'different-model'},
  ]
  for (const change of miss) assert.equal(cat.getResult({...key, ...change}), undefined)
  assert.throws(() => cat.rememberResult(key, [untrusted, untrusted]), /Invalid/)
  assert.throws(() => cat.rememberResult(key, [{...untrusted, score: NaN}]), /Invalid/)
  assert.equal(cat.getResult(key)?.length, 1)
})
