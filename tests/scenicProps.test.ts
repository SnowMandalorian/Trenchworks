import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import Module from 'manifold-3d'
import { examples, scenicStl, type ScenicSpec } from '../src/geometry/scenicProps'
import { verifyStl } from '../src/geometry/binaryStl'
import { importProp } from '../src/geometry/importProp'
import { importedMeshes } from '../src/geometry/buildTile'
import { initialTile, LIBRARY } from '../src/geometry/profile'
import { anchors } from '../src/editor/placement'
const api = await Module(); api.setup()
for (const spec of examples) {
  const resize = (size: number): ScenicSpec => spec.kind === 'cable-reel' ?
    {...spec,diameterMm:size} : {...spec,widthMm:size}
  test(spec.kind+' dimensions, deterministic watertight STL, editor import and placement', async () => {
    const bytes = scenicStl(api,spec)
    assert.deepEqual(new Uint8Array(bytes),new Uint8Array(readFileSync(new URL('../examples/scenic-props/'+spec.kind+'.stl',import.meta.url))))
    assert.deepEqual(bytes,scenicStl(api,spec))
    assert.notDeepEqual(scenicStl(api,resize(12)),scenicStl(api,resize(20)))
    for(const width of [12, spec.kind === 'cable-reel' ? spec.diameterMm : spec.widthMm, 20]){
      const data = scenicStl(api,resize(width))
      assert.ok(verifyStl(data,1)>12)
      const {kind,def,item} = await importProp(api,data,{name:spec.kind+'.stl',zone:'BERM_TOP',sizeMm:width,face:'-Z'})
      try {
        assert.ok(Math.abs(def.width-width)<.001)
        assert.ok(Math.abs(def.height-(spec.kind==='cable-reel'?10.2:8.6))<.001)
        assert.equal(Math.min(...item.positions.filter((_,i)=>i%3===2)),0)
        if(width<=16)assert.ok(anchors({...initialTile,props:[]},kind).length>0)
      }finally{delete LIBRARY[kind];importedMeshes.delete(kind)}
    }
    for(const bad of [NaN,Infinity,11.99,20.01])assert.throws(()=>scenicStl(api,resize(bad)),RangeError)
  })
}
