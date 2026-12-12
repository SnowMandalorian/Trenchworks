import test from 'node:test'
import assert from 'node:assert/strict'
import Module from 'manifold-3d'
import {Builder,extract} from '../src/geometry/buildTile'
import {binaryStl,encodeMesh,verifyStl} from '../src/geometry/binaryStl'
import {decode,inspect,indexMesh,bounds} from '../src/foundry/mesh'
import {apply,compareRepair} from '../src/foundry/operations'
import {ingest,MeshCache} from '../src/foundry/library'
const api=await Module();api.setup()
function cube(x=0,z=0,w=10){
 const b=new Builder(api)
 try{return extract(b.box(x,0,z,w,10,10),b)}finally{b.release()}
}
const a=cube()
test('native import, binary solid header, exact duplicate hashing, ASCII and malformed tables',async()=>{
 const bytes=binaryStl(a)
 new Uint8Array(bytes).set(new TextEncoder().encode('solid'))
 const f=new Blob([bytes]),original=await ingest('mesh.stl',f)
 assert.equal(original.asset.id,(await ingest('other.stl',f)).asset.id)
 assert.deepEqual(original.asset.report.mm,[10,10,10])
 const ascii=new TextEncoder().encode('solid a\nfacet normal 0 0 1 outer loop vertex 0 0 0 vertex 1e1 0 0 vertex 0 1 0 endloop endfacet\nendsolid a')
 assert.equal(inspect(await decode('a.stl',ascii.buffer)).report.open,3)
 await assert.rejects(decode('a.stl',ascii.slice(0,-15).buffer))
 await assert.rejects(decode('a.stl',bytes.slice(0,-1)))
 new DataView(bytes).setFloat32(96,NaN,true)
 await assert.rejects(decode('a.stl',bytes))
})
test('scale, pivot, mirror, orientation, copy and repairs',()=>{
 const original=a.positions.slice()
 const turned=apply(api,a,{kind:'pose',pose:{move:[2,0,0],scale:[-2,1,3],pivot:[5,5,0],degrees:[0,0,90]}})
 assert.deepEqual(bounds(turned),{low:[2,-5,0],high:[12,15,30],mm:[10,20,30]})
 assert.equal(inspect(turned).report.volume,6000)
 assert.deepEqual(a.positions,original)
 assert.equal(inspect(apply(api,a,{kind:'flip'})).report.inverted,1)
 const bad=indexMesh(a.positions,[...a.indices,...a.indices.slice(0,3),0,0,0])
 const fixed=apply(api,bad,{kind:'cleanup'})
 const comparison=compareRepair(bad,fixed)
 assert.equal(comparison.original.duplicates,1);assert.ok(comparison.original.nonManifold)
 assert.equal(comparison.retainedVertexDeviationMm,0)
 assert.ok(comparison.repaired.solid)
 assert.throws(()=>apply(api,a,{kind:'pose',pose:{scale:[0,1,1]}}))
})
test('closed plane cuts, base removal, crop, mounting recess, CSG and split',async()=>{
 for(const keep of ['positive','negative'] as const){
 const half=apply(api,a,{kind:'cut',normal:[0,0,1],offset:4,keep})
 assert.equal(bounds(half).mm[2],keep==='positive'?6:4)
 verifyStl(binaryStl(apply(api,half,{kind:'ground'})))
 }
 for(const [kind,expected] of [['union',1500],['subtract',500],['intersect',500]] as const){
 const out=apply(api,a,{kind},[cube(5)])
 assert.ok(Math.abs(inspect(out).report.volume-expected)<1e-6)
 }
 for(const kind of ['crop','recess'] as const)assert.ok(inspect(apply(api,a,{kind,low:[1,1,4],high:[6,6,11]})).report.solid)
 assert.throws(()=>apply(api,a,{kind:'intersect'},[cube(20)]))
 const pair=await decode('pair.stl',encodeMesh(apply(api,a,{kind:'union'},[cube(20,4)])))
 assert.equal(inspect(pair).report.floating,1)
 assert.equal(inspect(pair).report.shells,2)
 assert.equal(inspect(apply(api,pair,{kind:'shell',index:1})).report.shells,1)
 const cache=new MeshCache(a.positions.byteLength+a.indices.byteLength)
 cache.put('a',a);cache.put('b',a);assert.equal(cache.get('a'),undefined);assert.equal(cache.get('b'),a)
})
