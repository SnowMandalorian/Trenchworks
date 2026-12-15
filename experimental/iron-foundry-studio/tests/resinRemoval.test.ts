import test from 'node:test'
import assert from 'node:assert/strict'
import { encodeMesh } from '../../../src/geometry/binaryStl'
import { digest, type Mesh } from '../../../src/foundry/mesh'
import { convertResinRemoval, type ResinRemovalRequest } from '../resinRemoval'

function box(z=7,width=10):Mesh{
  const a=-width/2,b=width/2,t=z+4
  return {positions:new Float32Array([a,-4,z,b,-4,z,b,4,z,a,4,z,a,-4,t,b,-4,t,b,4,t,a,4,t]),
    indices:new Uint32Array([0,2,1,0,3,2,4,5,6,4,6,7,0,1,5,0,5,4,1,2,6,1,6,5,2,3,7,2,7,6,3,0,4,3,4,7]),groups:[]}
}
function post(x:number,z=7):Mesh{
  const p:number[]=[],f:number[]=[],n=16
  for(const zz of [0,z])for(let j=0;j<n;j++){const a=j*2*Math.PI/n;p.push(x+.3*Math.cos(a),.3*Math.sin(a),zz)}
  for(let j=0;j<n;j++){const b=(j+1)%n;f.push(j,b,b+n,j,b+n,j+n)}
  for(let j=1;j<n-1;j++)f.push(0,j+1,j,n,n+j,n+j+1)
  return {positions:Float32Array.from(p),indices:Uint32Array.from(f),groups:[]}
}
function stl(...meshes:Mesh[]){
  const p:number[]=[],f:number[]=[]
  for(const m of meshes){const n=p.length/3;for(const i of m.indices)f.push(i+n);p.push(...m.positions)}
  return encodeMesh({positions:Float32Array.from(p),indices:Uint32Array.from(f),groups:[]})
}
async function req(bytes:ArrayBuffer):Promise<ResinRemovalRequest>{return {original:new Blob([bytes]),inputSha256:await digest(bytes),rotation:[0,0,0],scale:[1,1,1]}}
test('review first; support selection cannot name primary or skip candidates; exact retained solid and original',async()=>{
  const bytes=stl(box(),post(1.6),post(-1.6,6.98)),job=await req(bytes)
  for(const removeShells of [undefined,[0,1],[1],[1,1]]){
    const out=await convertResinRemoval({...job,removeShells})
    assert.ok(!out.ok&&out.code==='review-required');assert.deepEqual(out.shells?.map(s=>s.id),[1,2])
  }
  const out=await convertResinRemoval({...job,removeShells:[1,2]})
  assert.ok(out.ok);assert.equal(out.receipt.mode,'separate-shells')
  assert.deepEqual(out.bounds,{min:[-5,-4,0],max:[5,4,4]})
  assert.deepEqual(new Uint8Array(out.stl),new Uint8Array(stl(box(0))))
  assert.equal(await digest(await job.original.arrayBuffer()),job.inputSha256)
})
test('overlapping contact, gap and floating alternate sculpt components fail closed',async()=>{
  for(const extra of [post(2,7.02),post(2,6.8),box(-4,1)]){
    const out=await convertResinRemoval({...await req(stl(box(),extra)),removeShells:[1]})
    assert.ok(!out.ok&&out.code==='ambiguous')
  }
})
test('single shell never declared clean; companion explicit with no identity claim; input pinning and A1 limit',async()=>{
  const job=await req(stl(box()))
  const fused=await convertResinRemoval(job);assert.ok(!fused.ok&&fused.code==='fused-or-single')
  const same=await convertResinRemoval({...job,companion:job.original});assert.ok(!same.ok&&same.code==='same-companion')
  const companion=new Blob([stl(box(10,11))])
  const valid=await convertResinRemoval({...job,companion,mirror:true,rotation:[0,0,Math.PI/2]})
  assert.ok(valid.ok&&valid.receipt.mode==='companion');assert.match(valid.receipt.reason,/not independently verified/);assert.deepEqual(valid.bounds,{min:[-4,-5.5,0],max:[4,5.5,4]})
  const large=await convertResinRemoval({...job,companion,scale:[32,32,32]});assert.ok(!large.ok&&large.code==='a1-size')
  const changed=await convertResinRemoval({...job,companion,inputSha256:'0'.repeat(64)});assert.ok(!changed.ok&&changed.code==='source-changed')
})

test('true fused pedestal and attached support struts are refused as one shell, without altering input',async()=>{
  // Voxel grid emits only exposed faces; the two struts are physically fused
  // to the model roof so no independent vertex component exists at either tip.
  const solid=(x:number,y:number,z:number)=>x>=0&&x<9&&y>=0&&y<5&&
    ((z>=5&&z<7)||(z>=0&&z<5&&y===2&&(x===2||x===6)))
  const dirs=[
    [[-1,0,0],[[0,0,0],[0,0,1],[0,1,1],[0,1,0]]],
    [[1,0,0],[[1,0,0],[1,1,0],[1,1,1],[1,0,1]]],
    [[0,-1,0],[[0,0,0],[1,0,0],[1,0,1],[0,0,1]]],
    [[0,1,0],[[0,1,0],[0,1,1],[1,1,1],[1,1,0]]],
    [[0,0,-1],[[0,0,0],[0,1,0],[1,1,0],[1,0,0]]],
    [[0,0,1],[[0,0,1],[1,0,1],[1,1,1],[0,1,1]]],
  ] as const
  const p:number[]=[],f:number[]=[]
  for(let x=0;x<9;x++)for(let y=0;y<5;y++)for(let z=0;z<7;z++){
    if(!solid(x,y,z))continue
    for(const [[dx,dy,dz],quad] of dirs)if(!solid(x+dx,y+dy,z+dz)){
      const v=p.length/3
      for(const [a,b,c] of quad)p.push(x+a,y+b,z+c)
      f.push(v,v+1,v+2,v,v+2,v+3)
    }
  }
  const attachedOverhang=stl({positions:Float32Array.from(p),indices:Uint32Array.from(f),groups:[]})
  const job=await req(attachedOverhang)
  const out=await convertResinRemoval({...job,removeShells:[1,2]})
  assert.ok(!out.ok&&out.code==='fused-or-single')
  const next=await convertResinRemoval({...job,companion:new Blob([stl(box())])})
  assert.ok(next.ok&&next.receipt.mode==='companion')
  // As an explicitly selected unsupported model relative to another source, this
  // watertight sculpture has a real non-bed flat underside between the struts.
  const retained=await convertResinRemoval({...await req(stl(box())),companion:new Blob([attachedOverhang])})
  assert.ok(retained.ok,JSON.stringify(retained))
  assert.equal(retained.bounds.min[2],0)
  assert.match(retained.receipt.reason,/enable FDM supports/)
  assert.deepEqual(new Uint8Array(retained.stl),new Uint8Array(attachedOverhang))
  assert.equal(await digest(await job.original.arrayBuffer()),job.inputSha256)
})

test('truncated and non-finite STL input refuses before output',async()=>{
  const bytes=stl(box(),post(1.5))
  const cut=await convertResinRemoval(await req(bytes.slice(0,-1)));assert.ok(!cut.ok)
  new DataView(bytes).setFloat32(100,NaN,true)
  const nan=await convertResinRemoval(await req(bytes));assert.ok(!nan.ok)
})
