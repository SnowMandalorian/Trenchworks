import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import Module from 'manifold-3d'
import {orchardStl,type OrchardSpec} from '../src/geometry/orchardCargo'
import {verifyStl} from '../src/geometry/binaryStl'
const hash=(s:ArrayBuffer)=>createHash('sha256').update(new Uint8Array(s)).digest('hex')
test('all six original miniature styles are repeatable, closed, oriented, grounded and distinct',async()=>{
 const api=await Module();api.setup();const hashes=new Set()
 for(const width of [14,16,18] as const)for(const stack of ['left','right'] as const){
  const s={width,stack},data=orchardStl(api,s),n=verifyStl(data,1),v=new DataView(data),lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity]
  let volume=0
  for(let i=0;i<n;i++){
   const vertices=[0,1,2].map(j=>[0,1,2].map(k=>v.getFloat32(96+50*i+12*j+4*k,true)))
   for(const p of vertices)for(let k=0;k<3;k++){lo[k]=Math.min(lo[k],p[k]);hi[k]=Math.max(hi[k],p[k])}
   const [a,b,c]=vertices;volume+=(a[0]*(b[1]*c[2]-b[2]*c[1])+a[1]*(b[2]*c[0]-b[0]*c[2])+a[2]*(b[0]*c[1]-b[1]*c[0]))/6
  }
  assert(volume>100);assert.equal(lo[2],0);assert.equal(hi[0]-lo[0],width);assert(n>100);hashes.add(hash(data));assert.equal(hash(orchardStl(api,s)),hash(data))
  if(width===14&&stack==='left'){assert.deepEqual(Buffer.from(data),readFileSync(new URL('../examples/orchard-cargo/orchard-skid.stl',import.meta.url)));console.log('stock bbox',lo,hi,'volume mm3',volume,'facets',n,'bytes',data.byteLength)}
 }
 assert.equal(hashes.size,6)
 for(const spec of [{width:100,stack:'left'},{width:NaN,stack:'left'},{width:16,stack:'other'}])assert.throws(()=>orchardStl(api,spec as OrchardSpec),RangeError)
})
