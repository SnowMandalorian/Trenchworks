// Independent test-only readback from the actual serialized STL. Not a print gate.
import { readFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'

export async function verify(path) {
  const b=await readFile(path)
  const n=b.readUInt32LE(80)
  assert(n>0 && b.length===84+50*n)
  const radix=3*n+1
  assert(Number.isSafeInteger(2*radix*radix))
  const vertices=new Map(),edges=new Float64Array(3*n),ids=[0,0,0]
  let volume=0
  for(let i=0;i<n;i++) {
    const p=Array.from({length:9},(_,j)=>b.readFloatLE(96+50*i+4*j))
    assert(p.every(Number.isFinite))
    for(let j=0;j<3;j++){
      const key=p.slice(3*j,3*j+3).join(',')
      if(!vertices.has(key))vertices.set(key,vertices.size)
      ids[j]=vertices.get(key)
    }
    for(let j=0;j<3;j++) {
      const a=ids[j],d=ids[(j+1)%3]
      assert.notEqual(a,d)
      edges[3*i+j]=2*(Math.min(a,d)*radix+Math.max(a,d))+(a>d?1:0)
    }
    const [a,d,c,x,y,z,u,v,w]=p
    const nx=(y-d)*(w-c)-(z-c)*(v-d)
    const ny=(z-c)*(u-a)-(x-a)*(w-c)
    const nz=(x-a)*(v-d)-(y-d)*(u-a)
    assert(Math.hypot(nx,ny,nz)>0)
    volume+=(a*nx+d*ny+c*nz)/6
  }
  edges.sort()
  for(let i=0;i<edges.length;i+=2) {
    assert(edges[i]%2===0 && edges[i+1]===edges[i]+1,
      'Missing opposite edge or more than two incident triangles')
  }
  assert(Number.isFinite(volume)&&volume>0)
  return {sha256:createHash('sha256').update(b).digest('hex'),facets:n,vertices:vertices.size,
    volumeMm3:volume,pairedOppositeEdges:true}
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url)
  for(const file of process.argv.slice(2))console.log(JSON.stringify({file:basename(file),...await verify(file)}))
