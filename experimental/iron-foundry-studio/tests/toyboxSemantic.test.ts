import assert from 'node:assert/strict'
import test from 'node:test'
import {deriveBuildTraits,parseBuildQuery,matchesBuildQuery} from '../toyboxSemantic'

const bounds={min:[0,0,0],max:[120,70,40]} as Parameters<typeof deriveBuildTraits>[0]['bounds']

test('role and variant evidence stay distinct; corners without noun remain discoverable',()=>{
  const t=deriveBuildTraits({name:'Trench_90°_Turn_Damaged.stl',bounds,
    catalog:{tags:['transition'],collections:[]},toybox:{tags:['entrance']}})
  assert.deepEqual(t.roles,[
    {id:'corner',source:'filename',phrase:'90 deg turn'},
    {id:'transition',source:'catalog',phrase:'transition'},
    {id:'entrance',source:'user',phrase:'entrance'},
  ])
  assert.deepEqual(t.variants.map(x=>x.id),['damaged','90°'])
  assert.deepEqual(t.compatibility,{dimensionsMm:[120,70,40],a1Bounds:'within',connector:'unverified'})
})
test('dimensions do not suggest geometry-specific roles or clearance',()=>{
  const a={name:'Anonymous_Unsupported.stl',bounds}
  assert.deepEqual(deriveBuildTraits(a).roles,[])
  assert.deepEqual(deriveBuildTraits(a).variants.map(x=>x.id),['unsupported'])
  assert.equal(deriveBuildTraits({...a,bounds:{...bounds,max:[256.1,1,1]}}).compatibility.a1Bounds,'outside')
  assert.equal(deriveBuildTraits({...a,bounds:{...bounds,max:[0,1,1]}}).compatibility.a1Bounds,'unknown')
})
test('practical query extracts AND-ed facets without needing literal tags to match',()=>{
  const query=parseBuildQuery('Trénch corner Bambu A1')
  assert.deepEqual(query,{text:'trench',roles:['corner'],a1:true})
  const a={name:'45 Degree Trench.stl',bounds}
  assert(matchesBuildQuery(deriveBuildTraits(a),query))
  assert(!matchesBuildQuery(deriveBuildTraits({...a,name:'Trench EndCap.stl'}),query))
  assert(!matchesBuildQuery(deriveBuildTraits({...a,bounds:{...bounds,max:[300,3,4]}}),query))
  assert.deepEqual(parseBuildQuery('tower constructor'),{text:'tower constructor',roles:[],a1:false})
})
