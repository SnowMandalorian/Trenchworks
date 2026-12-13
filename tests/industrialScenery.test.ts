import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import Module from 'manifold-3d'
import {industrialExamples,industrialStl,type IndustrialSpec} from '../src/geometry/industrialScenery'
import {verifyStl} from '../src/geometry/binaryStl'
import {importProp} from '../src/geometry/importProp'
import {importedMeshes} from '../src/geometry/buildTile'
import {initialTile,LIBRARY} from '../src/geometry/profile'
import {anchors} from '../src/editor/placement'
const api=await Module();api.setup()
for(const spec of industrialExamples)test(spec.kind+' parametric envelope, printable topology, reproducibility and real placement engine',async()=>{
 const box=spec.kind==='louver-box',mid=box?16:14,max=box?20:18
 const sized=(n:number):IndustrialSpec=>box?{kind:'louver-box',widthMm:n}:{kind:'kiln-stack',heightMm:n}
 const nominal=industrialStl(api,spec)
 assert.deepEqual(new Uint8Array(nominal),new Uint8Array(readFileSync(new URL('../examples/industrial-scenery/'+spec.kind+'.stl',import.meta.url))))
 assert.notDeepEqual(industrialStl(api,sized(12)),industrialStl(api,sized(max)))
 for(const n of [12,mid,max]){
   const bytes=industrialStl(api,sized(n))
   assert(verifyStl(bytes,1)>30)
   const {kind,def,item}=await importProp(api,bytes,{name:spec.kind+'.stl',zone:'BERM_TOP',sizeMm:n,face:'-Z'})
   try{
     for(const [actual,expected] of [[def.width,box?n:9.6],[def.depth,box?9:9.6],[def.height,box?5.3:n]]) assert(Math.abs(actual-expected)<.001)
     assert.equal(Math.min(...item.positions.filter((_,i)=>i%3===2)),0)
     if(n===mid) assert(anchors({...initialTile,props:[]},kind).length>0)
   }finally{delete LIBRARY[kind];importedMeshes.delete(kind)}
 }
 for(const invalid of [NaN,Infinity,11.99,max+.01])assert.throws(()=>industrialStl(api,sized(invalid)),RangeError)
})
