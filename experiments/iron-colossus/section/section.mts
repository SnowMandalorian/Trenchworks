/** Experimental rigid-world assembly sectioner. Never replaces the guided exporter. */
import { createHash } from 'node:crypto'
import { open, mkdir, mkdtemp, readFile, writeFile, rename, rm, lstat } from 'node:fs/promises'
import { basename, dirname, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import Module from 'manifold-3d'
import { encodeMesh, verifyStl } from '../../../src/geometry/binaryStl'
import { extract, Builder } from '../../../src/geometry/buildTile'

const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const fail = (x:string):never => { throw new Error(x) }
const finite = (x:unknown): x is number => typeof x==='number' && Number.isFinite(x)
const vec = (a:any,n:number) => Array.isArray(a) && a.length===n && a.every(finite)
const unit = (i:number) => [0,1,2].map(k=>+(i===k))
const valid = (s:any,label:string) => { if(s.status()!=='NoError'||s.isEmpty()||!(s.volume()>0)) fail(label+' is not a positive nonempty Manifold solid'); return s }
const readExact = async (f:any, b:Buffer, pos:number) => {
  let n=0; while(n<b.length){const k=await f.read(b,n,b.length-n,pos+n);if(!k.bytesRead)fail('Truncated binary STL');n+=k.bytesRead}
}
async function loadSTL(path:string, expected:string) {
  const f=await open(path,'r')
  try {
    const size=(await f.stat()).size, h=Buffer.alloc(84);if(size<84)fail('Truncated STL header')
    await readExact(f,h,0);const n=h.readUInt32LE(80)
    if(!n||size!==84+50*n)fail('Invalid binary STL face table')
    const sha=createHash('sha256').update(h), verts:number[]=[], seen=new Map<string,number>()
    const ix=new Uint32Array(n*3),chunk=8192, buf=Buffer.alloc(chunk*50)
    for(let start=0;start<n;start+=chunk){
      const count=Math.min(n-start,chunk), b=buf.subarray(0,50*count);await readExact(f,b,84+50*start);sha.update(b)
      for(let i=0;i<count;i++){
        const o=50*i
        for(let k=0;k<3;k++)if(!finite(b.readFloatLE(o+4*k)))fail('Non-finite normal')
        const face:number[][]=[]
        for(let j=0;j<3;j++){
          const p=[0,1,2].map(k=>b.readFloatLE(o+12+12*j+4*k))
          if(!p.every(finite))fail('Non-finite vertex')
          const key=p.join(',');let idx=seen.get(key);if(idx===undefined){idx=seen.size;seen.set(key,idx);verts.push(...p)}
          ix[3*(start+i)+j]=idx;face.push(p)
        }
        const [a,v,w]=face,d=v.map((x,j)=>x-a[j]),e=w.map((x,j)=>x-a[j])
        if(!(Math.hypot(d[1]*e[2]-d[2]*e[1],d[2]*e[0]-d[0]*e[2],d[0]*e[1]-d[1]*e[0])>0))fail('Degenerate source triangle; repair explicitly')
      }
    }
    if(sha.digest('hex')!==expected)fail('Original SHA-256 mismatch')
    return {n, positions:new Float32Array(verts), indices:ix}
  } finally {await f.close()}
}
function checkedConfig(r:any){
  const keys=['format','sourceSha256','sourceRole','sourceUrl','bedMm','marginMm','maxPieces','removeBelowZ','crop','foundation','seams','allowReviewCandidates','measureFaceRetention']
  if(!r || typeof r!=='object'||Object.keys(r).some(k=>!keys.includes(k)))fail('Unknown recipe field')
  if(r.format!=='colossus-section/1'||r.sourceRole!=='original'||!/^[a-f0-9]{64}$/.test(r.sourceSha256))fail('Require original source and SHA-256')
  if(r.sourceUrl!==undefined && typeof r.sourceUrl!=='string')fail('Invalid source URL')
  for(const k of ['allowReviewCandidates','measureFaceRetention'])if(r[k]!==undefined&&typeof r[k]!=='boolean')fail('Invalid option '+k)
  const bed=r.bedMm??[256,256,256],margin=r.marginMm??[5.5,5.5,5.5];if(!vec(bed,3)||!vec(margin,3)||bed.some((x:number,i:number)=>x<=0||margin[i]<0||2*margin[i]>=x))fail('Invalid build volume/margin')
  const max=r.maxPieces??64;if(!Number.isSafeInteger(max)||max<1)fail('Invalid part-count budget')
  if(r.removeBelowZ!==undefined&&!finite(r.removeBelowZ))fail('Invalid foundation removal')
  if(r.crop!==undefined&&(!vec(r.crop.low,3)||!vec(r.crop.high,3)||r.crop.low.some((v:number,k:number)=>v>=r.crop.high[k])))fail('Invalid crop box')
  if(r.seams!==undefined&&(!Array.isArray(r.seams)||r.seams.length!==3||r.seams.some((s:any)=>!Array.isArray(s)||!s.every(finite)||s.some((v:number,i:number)=>i>0&&s[i-1]>=v))))fail('Seams must be three sorted arrays')
  if(r.foundation){
    const {outline:p,bottomZ,topZ}=r.foundation
    if(!Array.isArray(p)||p.length<3||!p.every((v:any)=>vec(v,2))||!finite(bottomZ)||!finite(topZ)||bottomZ>=topZ)fail('Invalid foundation outline or elevation')
    const cross=(a:number[],b:number[],c:number[]) => (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])
    const on=(a:number[],b:number[],v:number[])=>cross(a,b,v)===0&&a.every((x,k)=>v[k]>=Math.min(x,b[k])&&v[k]<=Math.max(x,b[k]))
    let area=0;for(let i=0;i<p.length;i++){
      const a=p[i],b=p[(i+1)%p.length];if(a[0]===b[0]&&a[1]===b[1])fail('Zero-length foundation edge')
      area+=a[0]*b[1]-a[1]*b[0]
      for(let j=i+2;j<p.length;j++){if(i===0&&j===p.length-1)continue;const c=p[j],d=p[(j+1)%p.length]
        if(on(a,b,c)||on(a,b,d)||on(c,d,a)||on(c,d,b)||(Math.sign(cross(a,b,c))*Math.sign(cross(a,b,d))<0&&Math.sign(cross(c,d,a))*Math.sign(cross(c,d,b))<0))fail('Self-intersecting foundation outline')
      }
    }
    if(area<=0)fail('Provide a single counterclockwise outline without holes')
  }
  return {bed,margin,max,usable:bed.map((v:number,i:number)=>v-2*margin[i])}
}
function facePoints(m:any,i:number){return [0,1,2].map(j=>{const n=m.triVerts[i+j]*m.numProp;return Array.from(m.vertProperties.subarray(n,n+3)) as number[]})}
function capArea(s:any,axis:number,v:number,e:number){
  const m=s.getMesh(),u=(axis+1)%3,w=(axis+2)%3;let sum=0
  for(let i=0;i<m.triVerts.length;i+=3){const [a,b,c]=facePoints(m,i);if([a,b,c].every(p=>Math.abs(p[axis]-v)<=e))sum+=Math.abs((b[u]-a[u])*(c[w]-a[w])-(b[w]-a[w])*(c[u]-a[u]))/2}
  return sum
}
function faceSet(m:any,planes:number[][],eps:number,set:Set<string>,remove=false,retain?:(f:number[][])=>boolean){
  for(let i=0;i<m.triVerts.length;i+=3){const f=facePoints(m,i);if(planes.some((ps,k)=>ps.some(p=>Math.min(...f.map(v=>v[k]))<=p+eps&&Math.max(...f.map(v=>v[k]))>=p-eps)))continue
    if(retain&&!retain(f))continue;const xyz=f.map(p=>p.join(',')).sort().join(';');if(remove)set.delete(xyz);else set.add(xyz)
  }
}
export async function run(recipe:any,src:string,out:string){
  const cfg=checkedConfig(recipe),start=performance.now(),api=await Module();api.setup()
  const b=new Builder(api),keep=(x:any)=>b.keep(x);let tmp:string|undefined
  try {
    try{await lstat(out);fail('Output directory already exists; refusing overwrite')}catch(e:any){if(e.code!=='ENOENT')throw e}
    const input=await loadSTL(src,recipe.sourceSha256)
    let master=valid(keep(new api.Manifold(new api.Mesh({numProp:3,vertProperties:input.positions,triVerts:input.indices}))),'Source')
    const original={facets:input.n,volumeMm3:master.volume(),bounds:master.boundingBox()}
    if(recipe.removeBelowZ!==undefined)master=valid(keep(master.trimByPlane([0,0,1],recipe.removeBelowZ)),'Base removal')
    if(recipe.crop){const {low,high}=recipe.crop;master=valid(keep(master.intersect(b.box(low[0],low[1],low[2],...high.map((v:number,i:number)=>v-low[i]) as [number,number,number]))),'Crop')}
    if(recipe.foundation){const {outline,bottomZ,topZ}=recipe.foundation,base=keep(keep(api.Manifold.extrude([outline],topZ-bottomZ)).translate([0,0,bottomZ]))
      valid(keep(master.intersect(base)),'Foundation must overlap retained sculpt by positive volume');master=valid(keep(master.add(base)),'Adapted foundation')}
    const world=master.boundingBox(),vol=master.volume(),eps=Math.max(1e-5,...world.max.concat(world.min).map((v:number)=>Math.abs(v)*2e-7))
    const planes=world.min.map((lo:number,k:number)=>{const hi=world.max[k],count=Math.ceil((hi-lo)/cfg.usable[k]);if(count>cfg.max)fail('Predicted section count exceeds recipe budget')
      const a=recipe.seams?.[k]??Array.from({length:count-1},(_,i)=>lo+(hi-lo)*(i+1)/count)
      const pts=[lo,...a,hi];if(a.some((v:number)=>v<=lo||v>=hi)||pts.some((v:number,i:number)=>i&&v-pts[i-1]>cfg.usable[k]+eps))fail('Requested seams do not fit envelope');return a})
    if(planes.reduce((n:number,p:number[])=>n*(p.length+1),1)>cfg.max)fail('Predicted section count exceeds recipe budget')
    let pieces=[master];const seams:any[]=[]
    for(let k=0;k<3;k++)for(const v of planes[k]){const next:any[]=[]
      for(const p of pieces){
        const box=p.boundingBox()
        if(box.min[k]>=v||box.max[k]<=v){next.push(p);continue}
        const [hi,lo]=p.splitByPlane(unit(k),v).map(keep)
        for(const side of [hi,lo])if(side.status()!=='NoError')fail('Kernel split failure')
        if(!hi.isEmpty()&&!lo.isEmpty()){
          const gap=hi.boundingBox().min[k]-lo.boundingBox().max[k],pair=[capArea(lo,k,v,eps),capArea(hi,k,v,eps)]
          const error=Math.abs(p.volume()-hi.volume()-lo.volume()), areaDelta=Math.abs(pair[0]-pair[1])
          if(error>Math.max(1e-4,p.volume()*2e-6)||areaDelta>Math.max(1e-4,Math.max(...pair)*1e-5))fail('Volume or mating-cap mismatch')
          // A cut in empty space can legitimately leave a separation rather than a mating interface.
          if(pair.every(a=>a>0)&&Math.abs(gap)>eps)fail('Gap between mating planes exceeds tolerance')
          seams.push({axis:k,at:v,gapMm:gap,capAreasMm2:pair,volumeErrorMm3:error})
        }
        for(const side of [lo,hi])if(!side.isEmpty())next.push(valid(side,'Split part'))
      }pieces=next
    }
    if(!pieces.length)fail('No material remained')
    const fset=new Set<string>(),raw=new Set<string>()
    if(recipe.measureFaceRetention){
      faceSet(master.getMesh(),planes,eps,fset)
      // Conservative eligible region: exclude the whole Z-band occupied by the adapter,
      // triangles on crop boundaries and all seam-crossing triangles. No implicit rescale.
      const eligible=(f:number[][])=>f.every(p=>
        (recipe.removeBelowZ===undefined||p[2]>recipe.removeBelowZ+eps) &&
        (!recipe.foundation||p[2]>recipe.foundation.topZ+eps||p[2]<recipe.foundation.bottomZ-eps) &&
        (!recipe.crop||p.every((v,k)=>v>recipe.crop.low[k]+eps&&v<recipe.crop.high[k]-eps)))
      faceSet({numProp:3,triVerts:input.indices,vertProperties:input.positions},planes,eps,raw,false,eligible)
    }
    const far=fset.size,rawCount=raw.size
    await mkdir(dirname(resolve(out)),{recursive:true});tmp=await mkdtemp(resolve(dirname(out),'.colossus-section-'))
    const parts:any[]=[];let sum=0
    for(let i=0;i<pieces.length;i++){
      const p=pieces[i],box=p.boundingBox(),dims=box.max.map((v:number,k:number)=>v-box.min[k]);if(dims.some((v:number,k:number)=>v>cfg.usable[k]+eps))fail('Part outside usable printer envelope')
      if(recipe.measureFaceRetention){const m=p.getMesh();faceSet(m,planes,eps,fset,true);faceSet(m,planes,eps,raw,true)}
      // Z is grounded, not centered vertically. Brim clearance is reserved only in XY.
      const move=[cfg.margin[0]-box.min[0],cfg.margin[1]-box.min[1],-box.min[2]]
      const plate=valid(keep(p.translate(move)),'Grounded part'),v=p.volume();sum+=v
      const mesh=extract(plate,b),bytes=encodeMesh(mesh);let strict=false,reason=null
      try{verifyStl(bytes,1);strict=true}catch(e:any){reason=e.message}
      if(!strict&&!recipe.allowReviewCandidates)fail('Production STL gate rejected part: '+reason)
      const filename='part-'+String(i+1).padStart(3,'0')+(strict?'.strict.stl':'.review-only.stl')
      const data=new Uint8Array(bytes);await writeFile(resolve(tmp,filename),data,{flag:'wx'})
      parts.push({filename,worldBounds:box,plateBounds:plate.boundingBox(),plateToWorldMm:move.map(v=>-v),dimensionsMm:dims,facets:mesh.indices.length/3,volumeMm3:v,bytes:data.length,sha256:hash(data),strict,reason})
    }
    if(Math.abs(vol-sum)>Math.max(1e-4,vol*2e-6))fail('Assembly volume conservation failed')
    const report={format:'colossus-section-report/1',recipe,sourceName:basename(src),original,adapted:{bounds:world,volumeMm3:vol,facets:master.numTri()},usableMm:cfg.usable,seamPlanes:planes,seams,parts,cutVolumeResidualMm3:Math.abs(vol-sum),untouchedFaceAudit:recipe.measureFaceRetention?{basis:'adapted pre-split mesh, world-space triangles strictly away from every cut plane; unordered vertex triples',eligible:far,exactlyRetained:far-fset.size,rawSourceEligible:rawCount,rawSourceExactlyRetained:rawCount-raw.size,scope:'pre-serialization in original world coordinates; distinct unordered triples, not a distance or print-quality claim'}:null,elapsedMs:Math.round(performance.now()-start),peakProcessRssKiB:process.resourceUsage().maxRSS,physicalPrintVerified:false}
    await writeFile(resolve(tmp,'report.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'});await rename(tmp,out);tmp=undefined;return report
  } finally {b.release();if(tmp)await rm(tmp,{recursive:true,force:true})}
}
if(import.meta.url===pathToFileURL(process.argv[1]??'').href){try{const [rp,src,out]=process.argv.slice(2);if(!out)fail('Usage: node --import tsx section.mts RECIPE.json SOURCE.stl NEW_OUTPUT_DIRECTORY');const r=await run(JSON.parse(await readFile(rp,'utf8')),src,out);console.log(JSON.stringify({parts:r.parts.length,strict:r.parts.filter(p=>p.strict).length,report:resolve(out,'report.json')}))}
catch(e:any){console.error(e.message);process.exitCode=1}}
