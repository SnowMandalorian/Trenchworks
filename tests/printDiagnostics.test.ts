import assert from 'node:assert/strict'
import test from 'node:test'
import { inspectPrintGeometry,REPORT_TRIANGLE_LIMIT } from '../src/geometry/diagnostics/printReport'
type V=[number,number,number]
type Tri=[V,V,V]
const a:V=[0,0,0], b:V=[2,0,0], c:V=[0,2,0], d:V=[0,0,2]
const tetra:Tri[]=[[a,c,b],[a,b,d],[a,d,c],[b,c,d]]
function encode(tris:Tri[]) {
 const bytes=new ArrayBuffer(84+50*tris.length), dv=new DataView(bytes)
 dv.setUint32(80,tris.length,true)
 tris.forEach((tri,i)=>tri.forEach((v,j)=>v.forEach((n,k)=>dv.setFloat32(96+i*50+j*12+k*4,n,true))))
 return bytes
}
test('closed tetra: measured dimensions, bed comparison, immutable bytes and no physical guarantee',()=>{
 const bytes=encode(tetra), copy=new Uint8Array(bytes.slice(0))
 const r=inspectPrintGeometry(bytes,[2,2,2]); assert.ok(r.ok)
 assert.deepEqual(r.bounds,{minMm:[0,0,0],maxMm:[2,2,2],sizeMm:[2,2,2]})
 assert.deepEqual([r.edgeConnectedComponents,r.openEdges,r.nonManifoldEdges,r.inconsistentPairs,r.steepDownwardFaces],[1,0,0,0,0])
 assert.equal(r.fitsBedSpans,true); assert.match(r.physicalFit,/Not measured/); assert.deepEqual(new Uint8Array(bytes),copy)
})
test('disconnected suspended tetra has one steep underside; numeric span only, independent of bed origin',()=>{
 const moved=tetra.map(tri=>tri.map(([x,y,z])=>[x+100,y,z+10]) as Tri)
 const r=inspectPrintGeometry(encode([...tetra,...moved]),[100,10,10]); assert.ok(r.ok)
 assert.equal(r.edgeConnectedComponents,2); assert.equal(r.steepDownwardFaces,1); assert.equal(r.fitsBedSpans,false)
 const one=inspectPrintGeometry(encode(moved),[2,2,2]); assert.ok(one.ok); assert.equal(one.fitsBedSpans,true)
})
test('open faces, non-manifold edges, winding conflicts and below-bed coordinates distinguished',()=>{
 let r=inspectPrintGeometry(encode(tetra.slice(1))); assert.ok(r.ok); assert.equal(r.openEdges,3); assert.equal(r.fitsBedSpans,null)
 r=inspectPrintGeometry(encode([...tetra,tetra[0]])); assert.ok(r.ok); assert.equal(r.nonManifoldEdges,3)
 r=inspectPrintGeometry(encode([[a,b,c],...tetra.slice(1)])); assert.ok(r.ok); assert.equal(r.inconsistentPairs,3)
 r=inspectPrintGeometry(encode([[[0,0,-1],b,c]])); assert.ok(r.ok); assert.equal(r.belowBed,true)
})
test('malformed, empty, oversized, nonfinite, degenerate and invalid bed inputs return bounded failures',()=>{
 const big=new ArrayBuffer(84+50*(REPORT_TRIANGLE_LIMIT+1)); new DataView(big).setUint32(80,REPORT_TRIANGLE_LIMIT+1,true)
 for(const bytes of [new ArrayBuffer(4),encode([]),encode(tetra).slice(0,-1),encode([[[NaN,0,0],b,c]]),encode([[a,a,c]]),big]){
   assert.equal(inspectPrintGeometry(bytes).ok,false)
 }
 assert.equal(inspectPrintGeometry(encode(tetra),[1,0,1]).ok,false)
})
