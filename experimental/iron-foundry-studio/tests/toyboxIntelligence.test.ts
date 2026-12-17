import assert from 'node:assert/strict'
import test from 'node:test'
import {buildVisualSketch,classifyAsset,relatedAssets} from '../toyboxIntelligence'

function asset(name:string, max:[number,number,number]=[120,120,40]):Parameters<typeof classifyAsset>[0] {
  return {name,hash:'a'.repeat(64),triangles:100,bounds:{min:[0,0,0],max}}
}

test('local independent tags, compound words and abstention',()=>{
  const result=classifyAsset(asset('TrenchWall_90°_Corner_Sandbags_28mm.stl'))
  assert.equal(result.category,'Trenches & fortifications')
  assert(result.tags.includes('corner') && result.tags.includes('sandbags') && result.infantryScale)
  for(const [name,category] of [
    ['heavy_weapons_team','Weapons teams'],['Water Tank','Scatter terrain'],
    ['Terminator heavy infantry','Heavy infantry'],['CombatEngineer_Body_Supported.stl','Infantry'],
    ['tank building','Unclassified'],['stank.stl','Unclassified'],['anonymous.stl','Unclassified']
  ]) assert.equal(classifyAsset(asset(name)).category,category)
  const vague=classifyAsset({...asset('model.stl'),toybox:{sourcePath:'D:\\Tanks\\model.stl'}})
  assert(vague.uncertain && vague.confidence<.5 && vague.reason.includes('Folder'))
  assert.equal(classifyAsset(asset('32mm_base.stl')).infantryScale,false)
})
test('catalog and owner corrections are independent, including clearing tags',()=>{
  const a={...asset('01'),catalog:{category:'Craters',tags:['erosion'],collections:[]}}
  assert.equal(classifyAsset(a).category,'Craters & landscape')
  const r=classifyAsset({...a,toybox:{category:'Bases',tags:[]}})
  assert(r.manual && !r.uncertain)
  assert.deepEqual(r.tags,[])
  assert.equal(r.category,'Bases')
  assert(classifyAsset({...a,toybox:{category:'Unclassified'}}).uncertain)
  assert.deepEqual(a.catalog.tags,['erosion'])
})
test('nominal A1 envelope is not printability',()=>{
  assert(classifyAsset(asset('mesh',[256,256,256])).fitA1)
  for(const x of [0,257,NaN,-1]) {
    const r=classifyAsset(asset('mesh',[x,5,5]))
    assert(!r.fitA1 && r.review.length)
  }
  assert(classifyAsset(asset('pre-supported.stl')).review.length)
  assert.equal(classifyAsset(asset('unsupported.stl')).review.length,0)
})
test('similar size, possible and exact duplicates, set hints and sketches remain distinct',()=>{
  const a={...asset('a'),toybox:{sourcePath:'C:\\TrenchWorks\\a.stl'}}
  const b={...asset('b',[40,120,120]),hash:'b'.repeat(64),toybox:{sourcePath:'C:\\TrenchWorks\\b.stl'}}
  const r=relatedAssets(a,b)
  assert(!relatedAssets(a,{...b,toybox:{sourcePath:'D:\\TrenchWorks\\b.stl'}}).sameSet)
  assert(!relatedAssets({...a,toybox:{sourcePath:'TrenchWorks/a.stl'}},{...b,toybox:{sourcePath:'TrenchWorks/b.stl'}}).sameSet)
  assert(r.sameSet && r.possibleDuplicate && r.similarSize && !r.exactDuplicate && !r.similar)
  assert(relatedAssets(a,a).exactDuplicate && !relatedAssets(a,a).possibleDuplicate)
  assert(!relatedAssets(a,{...b,triangles:50}).possibleDuplicate)
  const preview=Float32Array.from({length:180},(_,i)=>i%3===2?i%40:i%120)
  assert(relatedAssets({...a,preview},{...a,preview:preview.slice()}).similar)
})

test('cold Shelf rows can match without retaining viewport buffers',()=>{
  const a=asset('first'), b={...asset('second'),hash:'b'.repeat(64)}
  const preview=Float32Array.from({length:180},(_,i)=>i%3===2?i%40:i%120)
  const visualSketch=buildVisualSketch(preview,a.bounds)!
  assert.equal(visualSketch.length,192)
  const cold={...b,visualSketch:visualSketch.slice()}
  assert(relatedAssets({...a,visualSketch},cold).similar)
  assert(relatedAssets({...a,preview},cold).similar)
  assert(!relatedAssets({...a,visualSketch:new Uint8Array(192).fill(255)},cold).similar)
  assert(relatedAssets({...a,preview,visualSketch:new Uint8Array(191)},cold).similar)
  assert.equal(buildVisualSketch(new Float32Array(0),a.bounds),undefined)
})
