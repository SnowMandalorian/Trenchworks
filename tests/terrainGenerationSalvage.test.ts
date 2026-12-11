import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import Module from 'manifold-3d'
import {generatePresetTile} from '../src/geometry/terrainGeneration/salvageYard'
import {valid} from '../src/editor/placement'
import {serializeProject,parseProject} from '../src/editor/projectFile'
import {buildTile} from '../src/geometry/buildTile'
import {binaryStl,verifyStl} from '../src/geometry/binaryStl'
test('existing saved presets retain independently recorded golden project bytes',()=>{
 const gold={'grimdark-industrial':'bc022c55d16340ffecf23cea842bba78364f0a28c75f62443d6062732eb48a58','forgotten-battlefield':'8531f836a6f8e0c314f62f9c796083fff81aa6d9237d720d4b282e71d16d39db'}
 for(const preset of Object.keys(gold) as (keyof typeof gold)[]){
  const tile=generatePresetTile({preset,seed:55,wear:.48,density:1})
  assert.equal(createHash('sha256').update(serializeProject({tile,assets:[]})).digest('hex'),gold[preset])
 }
})
test('cargo yard is coherent, repeatable, editable and legally positioned',()=>{
 const distinct=new Set<string>()
 for(const seed of [0,1,2,55,149,4294967295]){
  const r={preset:'salvage-yard' as const,seed,density:1,wear:.6}, t=generatePresetTile(r)
  assert.deepEqual(t,generatePresetTile(r));assert.equal(t.shape,'No Man’s Land');assert.equal(t.props.length,7)
  const posts=t.props.filter(p=>p.kind==='picket')
  assert.equal(posts.length,3)
  const spans=([ 'x','y'] as const).map(k=>Math.max(...posts.map(p=>p[k]))-Math.min(...posts.map(p=>p[k])))
  assert.ok(Math.min(...spans)<=6 && Math.max(...spans)>=36)
  assert.ok(t.props.every(p=>valid(t,p.kind,p,p.id)))
  distinct.add(JSON.stringify(t.props.map(p=>[p.x,p.y,p.q])))
  assert.deepEqual(generatePresetTile({...r,density:.5}).props,t.props.slice(0,4))
  assert.deepEqual(parseProject(serializeProject({tile:t,assets:[]})).tile,t)
 }
 assert.equal(distinct.size,6)
})
test('full-density salvage yard exports a single closed STL',async()=>{
 const api=await Module();api.setup()
 const t=generatePresetTile({preset:'salvage-yard',density:1,seed:55,wear:.6})
 assert.ok(verifyStl(binaryStl(buildTile(api,t)))>500)
})
