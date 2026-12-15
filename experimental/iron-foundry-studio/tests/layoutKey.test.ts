import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { layoutKey, type SavedScene } from '../storage'

const rows = (...groups: (string | undefined)[]): SavedScene['pieces'] =>
  groups.map((group, i) => ({
    id: String(i), hash: 'a'.repeat(64), position: [0, 0, 0], group, rotation: 0, scale: 1, mirror: false
  }))

test('compare membership for layout review but exact group IDs for freshness', () => {
  const variations = [undefined, 'red', 'blue', 'green']
  const keys = new Map<string, string>(), memberships = new Map<string, string>()
  for (const a of variations) for (const b of variations)
    for (const c of variations) for (const d of variations) {
      const groups = [a,b,c,d]
      const key = layoutKey(rows(...groups), 'membership')
      const mask = groups.map(g => groups.map(h => Number(g !== undefined && g === h)).join('')).join('/')
      assert.equal(keys.get(mask) ?? key, key, 'same partition, arbitrary group IDs')
      assert.equal(memberships.get(key) ?? mask, mask, 'different partitions are never equal')
      keys.set(mask, key)
      memberships.set(key, mask)
    }
  assert.notEqual(layoutKey(rows('red','red'),'stored'), layoutKey(rows('blue','blue'),'stored'))
  assert.notEqual(layoutKey(rows('red','red'),'stored'), layoutKey(rows(undefined,undefined),'stored'))
})

test('project comparison retains ordered placement fields and ignores transient data', () => {
  const [one, two] = rows(undefined, undefined)
  const expected = layoutKey([one,two], 'membership')
  assert.notEqual(layoutKey([two,one], 'membership'), expected)
  for (const change of [{label:'Revised'}, {mirror:true}, {scale:2}, {rotation:15}, {id:'3'}, {hash:'b'.repeat(64)}]) {
    assert.notEqual(layoutKey([{...one,...change},two], 'membership'), expected)
  }
  const transient = {...one, preview:new Float32Array(9), label:undefined}
  delete transient.group
  assert.equal(layoutKey([transient,two], 'membership'), expected)
})
