import {test} from 'node:test'
import assert from 'node:assert/strict'
import Module from 'manifold-3d'
import {generateScenicTile,normalizeScenicRecipe,type ScenicPreset} from '../src/geometry/terrainGeneration'
import {parseProject,serializeProject} from '../src/editor/projectFile'
import {valid} from '../src/editor/placement'
import {binaryStl,verifyStl} from '../src/geometry/binaryStl'
import {buildTile} from '../src/geometry/buildTile'

test('canonical recipe handles nonfinite, extremes, missing values and invalid presets',()=>{
  assert.deepEqual(normalizeScenicRecipe({seed:NaN,wear:Infinity,density:NaN}),normalizeScenicRecipe())
  assert.equal(normalizeScenicRecipe({seed:1e14}).seed,4294967295)
  assert.equal(normalizeScenicRecipe({seed:-9}).seed,0)
  assert.equal(normalizeScenicRecipe({seed:9.9}).seed,9)
  assert.equal(normalizeScenicRecipe({preset:'unknown' as ScenicPreset}).preset,'grimdark-industrial')
  assert.equal(generateScenicTile({density:-1}).props.length,0)
  assert.equal(normalizeScenicRecipe({wear:1.1}).wear,1)
})
test('both presets emit deterministic, independent, legal prop layouts which survive real codec',()=>{
  for(const preset of ['grimdark-industrial','forgotten-battlefield'] as const){
    for(const seed of [0,55,4294967295]){
      const r={seed,wear:.42,density:1,preset},tile=generateScenicTile(r)
      assert.deepEqual(tile,generateScenicTile(r));assert.equal(tile.props.length,6)
      assert.equal(new Set(tile.props.map(p=>p.id)).size,6)
      assert.notDeepEqual(tile.props.map(p=>[p.x,p.y,p.q]),generateScenicTile({...r,seed:seed+1===4294967296?4:seed+1}).props.map(p=>[p.x,p.y,p.q]))
      for(const p of tile.props) assert.ok(valid(tile,p.kind,p,p.id))
      assert.deepEqual(parseProject(serializeProject({tile,assets:[]})).tile,tile)
      assert.deepEqual(generateScenicTile({...r,density:.5}).props,tile.props.slice(0,3))
    }
  }
})
test('representative fully populated generated tiles yield verified single-shell geometry',async()=>{
 const api=await Module();api.setup()
 for(const preset of ['grimdark-industrial','forgotten-battlefield'] as const) {
   const t=generateScenicTile({seed:55,preset,density:1})
   const bytes=binaryStl(buildTile(api,t));assert.ok(verifyStl(bytes)>500)
 }
})
