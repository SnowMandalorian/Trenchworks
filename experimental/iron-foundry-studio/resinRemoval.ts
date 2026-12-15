import { bounds, digest, type Mesh, type V } from '../../src/foundry/mesh'
import { encodeMesh } from '../../src/geometry/binaryStl'
import { binaryCount } from './geometryContract'
import { readSource, audit, signedVolume } from './geometryTopology'
import { crossings } from './intersections'

export type ResinBounds = {min:V,max:V}
export type ResinRemovalRequest = {original:Blob,inputSha256:string,rotation:V,scale:V,mirror?:boolean,companion?:Blob,removeShells?:number[]}
export type ResinShell = {id:number,faces:number,bounds:ResinBounds}
export type ResinRemovalResult =
  | {ok:true,stl:ArrayBuffer,bounds:ResinBounds,receipt:{mode:'companion'|'separate-shells',inputSha256:string,outputSha256:string,companionSha256?:string,removedShells:number[],reason:string}}
  | {ok:false,code:string,reason:string,shells?:ResinShell[]}
const MAX_FACES=350_000
const fail=(code:string,reason:string,shells?:ResinShell[]):ResinRemovalResult=>({ok:false,code,reason,shells})
const box=(m:Mesh):ResinBounds=>{const b=bounds(m);return {min:b.low,max:b.high}}

async function source(blob:Blob){
  if (!(blob instanceof Blob)||blob.size>84+MAX_FACES*50) throw Error('Input exceeds the conversion budget. Nothing was changed.')
  const bytes=await blob.arrayBuffer()
  const n=binaryCount(bytes)
  if (!n||n>MAX_FACES) throw Error('Choose a complete binary STL with at most 350,000 triangles.')
  return {bytes,mesh:await readSource(bytes)}
}
function split(m:Mesh) {
  const p=m.positions,f=m.indices,count=p.length/3
  const root=new Int32Array(count).map((_,i)=>i)
  const find=(n:number)=>{while(root[n]!==n){root[n]=root[root[n]];n=root[n]}return n}
  for(let i=0;i<f.length;i+=3){const a=find(f[i]);root[find(f[i+1])]=a;root[find(f[i+2])]=a}
  const groups=new Map<number,{p:number[],f:number[],index:Map<number,number>}>()
  for(let i=0;i<f.length;i+=3){
    const key=find(f[i])
    let g=groups.get(key)
    if(!g){if(groups.size>=128)throw Error('Too many separate shells to review safely.');g={p:[],f:[],index:new Map()};groups.set(key,g)}
    for(let j=0;j<3;j++){
      const v=f[i+j];let local=g.index.get(v)
      if(local===undefined){local=g.p.length/3;g.index.set(v,local);g.p.push(p[3*v],p[3*v+1],p[3*v+2])}
      g.f.push(local)
    }
  }
  return Array.from(groups.values(),g=>({positions:Float32Array.from(g.p),indices:Uint32Array.from(g.f),groups:[]} as Mesh))
}

function requireSolid(m:Mesh){
  audit(m)
  if(signedVolume(m)<=0||crossings(m,1).length)throw Error('Retained geometry is inward-facing or self-intersecting. No STL was produced.')
}

// A flat downward facet at the model's minimum Z must cover the post centre.
// If the model is tilted, contact intersects, or no certain flat mating face
// exists, this route never guesses. It must not remove a fused component.
function under(model:Mesh,z:number,x:number,y:number){
  const {positions:p,indices:f}=model
  for(let i=0;i<f.length;i+=3){
    const a=3*f[i],b=3*f[i+1],c=3*f[i+2]
    if(p[a+2]!==z||p[b+2]!==z||p[c+2]!==z)continue
    const side=(u:number,v:number)=>(p[v]-p[u])*(y-p[u+1])-(p[v+1]-p[u+1])*(x-p[u])
    if ((p[b]-p[a])*(p[c+1]-p[a+1])-(p[b+1]-p[a+1])*(p[c]-p[a])<0 &&
        side(a,b)<=0&&side(b,c)<=0&&side(c,a)<=0)return true
  }
  return false
}

function qualifies(post:Mesh,s:ResinBounds,model:Mesh,b:ResinBounds,base:number){
  const [w,d,h]=s.max.map((v,i)=>v-s.min[i]),x=(s.min[0]+s.max[0])/2,y=(s.min[1]+s.max[1])/2
  if(w<=0||d<=0||Math.max(w,d)>3||Math.max(w,d)/Math.min(w,d)>1.2||h<3*Math.max(w,d)||s.min[2]>base+0.02)return false
  const p=post.positions, rings=new Map<number,number[]>()
  for(let i=0;i<p.length;i+=3){const row=rings.get(p[i+2])??[];row.push(Math.hypot(p[i]-x,p[i+1]-y));rings.set(p[i+2],row);if(rings.size>12)return false}
  if(Array.from(rings.values()).some(r=>r.length<8||Math.max(...r)-Math.min(...r)>.025))return false
  const gap=b.min[2]-s.max[2]
  return gap>=0&&gap<=.05&&under(model,b.min[2],x,y)
}

function transform(m:Mesh,{rotation,scale,mirror}:ResinRemovalRequest):Mesh{
  if(!Array.isArray(rotation)||!Array.isArray(scale)||rotation.length!==3||scale.length!==3||
     ![...rotation,...scale].every(Number.isFinite)||scale.some(s=>s<=0)|| (mirror!==undefined&&typeof mirror!=='boolean'))
    throw Error('Choose finite rotations and positive scale.')
  const [a,b,c]=rotation.map(v=>Math.abs(v% (Math.PI/2))<1e-12?Math.round(v/(Math.PI/2))*(Math.PI/2):v)
  const c0=Math.cos(a),c1=Math.cos(b),c2=Math.cos(c),s0=Math.sin(a),s1=Math.sin(b),s2=Math.sin(c)
  const p64=new Float64Array(m.positions.length),f=m.indices.slice()
  let zMin=Infinity
  for(let i=0;i<p64.length;i+=3){
    const x=m.positions[i]*scale[0]*(mirror?-1:1),y=m.positions[i+1]*scale[1],z=m.positions[i+2]*scale[2]
    const x1=x*c2-y*s2,y1=x*s2+y*c2,x2=x1*c1+z*s1,z2=-x1*s1+z*c1
    p64[i]=x2;p64[i+1]=y1*c0-z2*s0;p64[i+2]=y1*s0+z2*c0;zMin=Math.min(zMin,p64[i+2])
  }
  for(let i=2;i<p64.length;i+=3)p64[i]-=zMin
  if(mirror)for(let i=0;i<f.length;i+=3)[f[i+1],f[i+2]]=[f[i+2],f[i+1]]
  return {positions:Float32Array.from(p64),indices:f,groups:[]}
}

export async function convertResinRemoval(req:ResinRemovalRequest):Promise<ResinRemovalResult>{
  try {
    const original=await source(req.original)
    const hash=await digest(original.bytes)
    if(hash!==req.inputSha256)return fail('source-changed','The source checksum no longer matches. Select the original again.')
    let retained:Mesh,companionSha256:string|undefined,removedShells:number[]=[],mode:'companion'|'separate-shells',reason:string
    if(req.companion){
      const clean=await source(req.companion)
      companionSha256=await digest(clean.bytes)
      if(companionSha256===hash)return fail('same-companion','The clean companion is the original file. Choose a separate unsupported version.')
      retained=clean.mesh;mode='companion'
      reason='Used your selected unsupported companion. A matching sculpt was not independently verified; compare the preview before slicing.'
    }else{
      const shells=split(original.mesh)
      if(shells.length<2)return fail('fused-or-single','One connected shell. Fused resin supports cannot be safely separated without an unsupported companion or upstream model.')
      const bb=shells.map(box),base=Math.min(...bb.map(b=>b.min[2]))
      const model=shells.findIndex((_,j)=>shells.every((post,i)=>i===j||qualifies(post,bb[i],shells[j],bb[j],base)))
      if(model<0)return fail('ambiguous','The model and supports cannot be separated confidently. Select a known unsupported companion instead.')
      const proposals=shells.flatMap((m,id)=>id===model?[]:[{id,faces:m.indices.length/3,bounds:bb[id]}])
      const requested=new Set(req.removeShells??[])
      if (requested.size!==proposals.length||requested.size!==req.removeShells?.length||proposals.some(s=>!requested.has(s.id)))
        return fail('review-required','Confirm all identified removable support shells. No mesh has changed.',proposals)
      for(const {id} of proposals)requireSolid(shells[id])
      retained=shells[model];mode='separate-shells';removedShells=proposals.map(s=>s.id)
      reason='Removed only explicitly confirmed separate round posts. Retained sculpt triangles were not simplified or reconstructed.'
    }
    requireSolid(retained)
    const cast=transform(retained,req)
    const outBounds=box(cast)
    if(outBounds.min[2]!==0||outBounds.max.some((v,i)=>v-outBounds.min[i]>256))
      return fail('a1-size','Result does not fit the A1’s 256 mm volume without resizing. No STL was produced.')
    const contract=audit(cast)
    const stl=encodeMesh(cast)
    const reread=await readSource(stl)
    contract.compare(reread)
    requireSolid(reread)
    return {ok:true,stl,bounds:box(reread),receipt:{mode,inputSha256:hash,outputSha256:await digest(stl),companionSha256,removedShells,reason:reason+' Inspect the slice in Bambu Studio and enable FDM supports where needed.'}}
  } catch(e){return fail('unsafe-or-invalid',e instanceof Error?e.message:'The geometry cannot be safely converted.')}
}
