// Compare strict single-shell qualification to per-island checks. Never emit geometry.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {join} from 'node:path'
import {verifyStl} from '../../../src/geometry/binaryStl'

function split(v:DataView) {
  const n = v.getUint32(80,true)
  const parent = Int32Array.from({length:n}, (_,i)=>i)
  const seen = new Map<string,number>()
  function root(i:number){
    while(parent[i]!==i){parent[i]=parent[parent[i]]; i=parent[i]}
    return i
  }
  for(let i=0;i<n;i++){
    const points = [0,12,24].map(o=>[0,4,8].map(k=>v.getFloat32(96+50*i+o+k,true)).join(','))
    for(let j=0;j<3;j++){
      const edge = [points[j],points[(j+1)%3]].sort().join(';')
      const previous = seen.get(edge)
      if(previous===undefined) seen.set(edge,i)
      else parent[root(i)]=root(previous)
    }
  }
  const parts = new Map<number,number[]>()
  for(let i=0;i<n;i++){
    const r=root(i)
    if(!parts.has(r))parts.set(r,[])
    parts.get(r)!.push(i)
  }
  return Array.from(parts.values(), faces=>{
    const chunk = new ArrayBuffer(84+50*faces.length), data = new DataView(chunk)
    data.setUint32(80,faces.length,true)
    const lo=[Infinity,Infinity,Infinity], hi=[-Infinity,-Infinity,-Infinity]
    faces.forEach((id,i)=>{
      new Uint8Array(chunk,84+50*i,50).set(new Uint8Array(v.buffer,84+50*id,50))
      for (let j=0;j<9;j++){
        const val=data.getFloat32(96+50*i+j*4,true)
        lo[j%3]=Math.min(lo[j%3],val);hi[j%3]=Math.max(hi[j%3],val)
      }
    })
    assert.equal(lo[2],0)
    return {lo,hi,facets:verifyStl(chunk)}
  }).sort((a,b)=>a.lo[0]-b.lo[0] || a.lo[1]-b.lo[1])
}

function check(bytes:ArrayBuffer){
  try{return {accepted:true,facets:verifyStl(bytes)}}
  catch(e){return {accepted:false,reason:String(e)}}
}
const dir=process.argv[2]
for(const lane of ['native','browser','blender']){
  for(const op of ['union','subtract','intersect','shrine']){
    const file = lane==='blender' ?
      join(dir,lane,op==='shrine'?'ba272-shrine-transform':op,'candidate','candidate.stl'):
      join(dir,lane,op==='shrine'?(lane==='native'?'ba272-solid.stl':'ba272-shrine.stl'):op+'.stl')
    if(lane==='blender' && ['union','subtract'].includes(op))continue // no release, see ash.py
    const bytes=Uint8Array.from(readFileSync(file)).buffer, v=new DataView(bytes)
    const sha256=createHash('sha256').update(new Uint8Array(bytes)).digest('hex')
    const raw=check(bytes)
    let z=Infinity
    for(let i=104;i<bytes.byteLength;i+=50)
      for(let j=0;j<36;j+=12)z=Math.min(z,v.getFloat32(i+j,true))
    for(let i=104;i<bytes.byteLength;i+=50)
      for(let j=0;j<36;j+=12)v.setFloat32(i+j,v.getFloat32(i+j,true)-z,true)
    const grounded=check(bytes)
    const islands=op==='subtract'?split(v):undefined
    if(islands){
      assert(!grounded.accepted && islands.length===6)
      assert.equal(islands.reduce((a,x)=>a+x.facets,0),v.getUint32(80,true))
    }
    console.log(JSON.stringify({lane,op,sha256,raw,z,grounded,islands}))
  }
}
