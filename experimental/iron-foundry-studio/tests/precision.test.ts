import { strict as assert } from 'node:assert'
import test from 'node:test'
import type { AssetData } from '../assets'
import type { SavedScene } from '../storage'
import { dimensions, hasResizedSource, nudgePosition, resizeAtBase } from '../precision'

const piece: SavedScene['pieces'][number] = {
  id: 'one', hash: 'a'.repeat(64), position: [5,6,8], mirror: true, rotation: 90, scale: 2,
}
const box: AssetData['bounds'] = {min: [-8,0,-4], max: [2,10,11]}

test('full source mm stay on local axes; resizing a turned mirror retains base centre and is reversible', () => {
  assert.deepEqual(dimensions(box), [10,10,15])
  const update = resizeAtBase(piece, box, 3)
  assert.deepEqual(update, {position:[10,3,12],scale:3})
  assert.deepEqual(dimensions(box,update.scale), [30,30,45])
  assert.deepEqual(resizeAtBase({...piece,...update},box,2), {position:piece.position,scale:2})
  assert.deepEqual(piece.position,[5,6,8])
})

test('no unrepresentable or out-of-policy scale; endpoints allowed', () => {
  for (const n of [NaN, Infinity, -1, 0, .0099, 100.1]) assert.throws(() => resizeAtBase(piece,box,n))
  for (const n of [.01,100]) assert.equal(resizeAtBase(piece,box,n).scale,n)
})

test('world nudges do not rotate, mirror, or mutate the original', () => {
  assert.deepEqual(nudgePosition(piece.position,0,-.1),[4.9,6,8])
  assert.deepEqual(nudgePosition(piece.position,1,5),[5,11,8])
  assert.deepEqual(nudgePosition(piece.position,2,1),[5,6,9])
})

test('resizing provenance reads checked transforms, never filenames', () => {
  const edit = { kind:'join',parents:[],recipe:JSON.stringify({transforms:[{scale:1},{scale:.65}]}) }
  assert.equal(hasResizedSource(edit),true)
  assert.equal(hasResizedSource({...edit,recipe:'{' }),false)
  assert.equal(hasResizedSource({...edit,recipe:'{"transforms":[{"scale":1}]}' }),false)
})
