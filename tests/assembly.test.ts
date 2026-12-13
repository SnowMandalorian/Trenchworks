import test from 'node:test'
import assert from 'node:assert/strict'
import Module from 'manifold-3d'
import { foundation } from '../src/field/linked/foundation'
import { batches } from '../src/field/linked/pack'
import { inspectStl, verifyStl } from '../src/geometry/binaryStl'
import { empty } from '../src/field/model'

test('assembly groups translated and turned instances but preserves mirror and scale variants', () => {
  const p = { id: '1', asset: 'sha256-'+'a'.repeat(64), x:0,y:0,z:0,angle:0,scale:1,mirrorX:false }
  const items = [p, {...p,id:'2',x:120,angle:90}, {...p,id:'3',mirrorX:true}, {...p,id:'4',scale:2}]
  assert.deepEqual(batches({...empty(),items}).map(g=>g.length), [2,1,1])
})

test('split base checks both serialized halves, loose key, bounds and material conservation', async () => {
  const api=await Module()
  api.setup()
  for(const width of [80,360,460,490]){
    const result=foundation(api,width,240)
    assert.equal(result.parts.length,3)
    assert.ok(result.residual<0.001)
    for(const {bytes} of result.parts){
      assert.ok(verifyStl(bytes)>0)
      assert.equal(inspectStl(bytes).steep,0)
      const broken=bytes.slice(0,-50)
      new DataView(broken).setUint32(80,(broken.byteLength-84)/50,true)
      assert.throws(()=>inspectStl(broken),/open edge/)
    }
  }
  assert.throws(()=>foundation(api,491,200))
  assert.throws(()=>foundation(api,360,246))
})
