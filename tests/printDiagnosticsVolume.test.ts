import assert from 'node:assert/strict'
import {test} from 'node:test'
import {readFileSync} from 'node:fs'
import {inspectPrintGeometry} from '../src/geometry/diagnostics/printReport'

type Pt=[number,number,number]
type Face=[Pt,Pt,Pt]
const vertices:Pt[]=[[0,0,0],[2,0,0],[0,3,0],[0,0,4]]
const faces:Face[]=[[0,2,1],[0,1,3],[0,3,2],[1,2,3]].map(t=>t.map(i=>vertices[i]) as Face)
function encode(f:Face[]) {
 const b=new ArrayBuffer(84+50*f.length),v=new DataView(b);v.setUint32(80,f.length,true)
 f.forEach((tri,i)=>tri.forEach((pt,j)=>pt.forEach((n,k)=>v.setFloat32(96+50*i+12*j+4*k,n,true))))
 return b
}
const volume=(faces:Face[])=>inspectPrintGeometry(encode(faces)).modeledVolume
test('tetra has 4 mm³ for differently ordered triangles and a distant exactly representable translation',()=>{
 for(const fig of [faces,[...faces].reverse(),faces.map(t=>t.map(([x,y,z])=>[x+2**20,y-2**20,z+2**20]) as Face)]){
  const b=encode(fig),before=b.slice(0),v=inspectPrintGeometry(b).modeledVolume
  assert.equal(v.kind,'estimate');assert.equal(v.cubicMillimeters,4);assert.deepEqual(b,before)
 }
})
test('invalid, degenerate, reversed, open and inconsistent geometry never report unsigned material',()=>{
 assert.equal(inspectPrintGeometry(new ArrayBuffer(0)).modeledVolume.kind,'unknown')
 for(const fig of [faces.slice(1),faces.map(([a,b,c]):Face=>[a,c,b]),[[faces[0][0],faces[0][0],faces[0][2]]] as Face[],[[faces[0][0],faces[0][2],faces[0][1]] as Face,...faces.slice(1)]])
  assert.equal(volume(fig).kind,'unknown')
})
test('overlapping closed shells do not double-count even when each is individually valid',()=>{
 const moved=faces.map(f=>f.map(([x,y,z])=>[x+.25,y+.25,z+.25]) as Face)
 const r=inspectPrintGeometry(encode([...faces,...moved]));assert.ok(r.ok)
 assert.equal(r.edgeConnectedComponents,2);assert.equal(r.modeledVolume.kind,'unknown')
})
test('real exported Straight fixture has positive bounded volume matching an independent projected-area integral',()=>{
 const bytes=Uint8Array.from(readFileSync(new URL('../examples/Straight-duckboards.stl',import.meta.url)))
 const v=new DataView(bytes.buffer),r=inspectPrintGeometry(bytes.buffer);assert.ok(r.ok)
 assert.equal(r.modeledVolume.kind,'estimate')
 // Divergence theorem with F=(0,0,z): integrate average Z * signed projected XY area.
 let sum=0
 for(let i=0;i<v.getUint32(80,true);i++){
  const p=(j:number,k:number)=>v.getFloat32(96+50*i+12*j+4*k,true)
  const cross=(p(1,0)-p(0,0))*(p(2,1)-p(0,1))-(p(1,1)-p(0,1))*(p(2,0)-p(0,0))
  sum+=cross*(p(0,2)+p(1,2)+p(2,2))/6
 }
 assert(sum>0);assert(Math.abs(sum-r.modeledVolume.cubicMillimeters)<1e-8*sum)
 assert(sum<=r.bounds.sizeMm.reduce((a,b)=>a*b,1))
})
