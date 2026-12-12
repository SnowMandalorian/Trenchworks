/** Cathedral display-base engineering coupon, not scene art or a printing qualification. */
import { open, readFile, mkdir, mkdtemp, rename, rm, lstat, writeFile } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import Module from 'manifold-3d'
import { Builder, extract } from '../../../src/geometry/buildTile'
import { binaryStl } from '../../../src/geometry/binaryStl'

const finite=Number.isFinite,sha=(b:Uint8Array)=>createHash('sha256').update(b).digest('hex')
function check(p:unknown,m:string):asserts p { if(!p)throw Error(m) }
const empty=()=>({lo:[Infinity,Infinity,Infinity],hi:[-Infinity,-Infinity,-Infinity]})
function include(b:ReturnType<typeof empty>,p:number[]){for(let i=0;i<3;i++){b.lo[i]=Math.min(p[i],b.lo[i]);b.hi[i]=Math.max(p[i],b.hi[i])}}
async function scan(path:string,cb:(p:number[][])=>void){
 const f=await open(path,'r'); const take=async(b:Buffer,pos:number)=>{let i=0;while(i<b.length){const k=await f.read(b,i,b.length-i,pos+i);check(k.bytesRead>0,'Truncated STL');i+=k.bytesRead}}
 try{const stat=await f.stat();check(stat.size>=84,'Short STL');const h=Buffer.alloc(84);await take(h,0);const n=h.readUInt32LE(80)
  check(n>0&&stat.size===84+n*50,'Invalid binary STL');const hasher=createHash('sha256').update(h),buf=Buffer.alloc(8192*50)
  for(let i=0;i<n;i+=8192){const N=Math.min(8192,n-i),b=buf.subarray(0,N*50);await take(b,84+50*i);hasher.update(b)
   for(let j=0;j<N;j++){const f:number[][]=[];for(let v=0;v<3;v++)f.push([0,1,2].map(k=>b.readFloatLE(50*j+12+12*v+4*k)));check(f.flat().every(finite),'Nonfinite vertex');cb(f)}}
  return {facets:n,sha256:hasher.digest('hex')}
 }finally{await f.close()}
}
// Clip each facet to the half-space through the top of the seating band. The lower
// boundary is the minimum source Z, so edge intersections yield true XY extrema.
async function measure(s:any,recipeDir:string,depth:number){
 if(s.kind==='report-envelope'){
  check(s.reportedSizeXY?.length===2&&s.reportedSizeXY.every((v:number)=>finite(v)&&v>0),'Invalid surrogate')
  return {evidence:'report-only maximum envelope; not a locally measured foot',width:s.reportedSizeXY[0],length:s.reportedSizeXY[1],sourceSha256:null,reportReference:s.reportReference}
 }
 check(s.kind==='actual-binary-stl'&&typeof s.path==='string'&&/^[a-f0-9]{64}$/.test(s.expectedSha256),'Provide a hash-pinned actual source or clearly labelled envelope')
 const src=resolve(recipeDir,s.path),bounds=empty(),h=await scan(src,f=>f.forEach(v=>include(bounds,v)))
 check(h.sha256===s.expectedSha256,'Source hash mismatch: '+s.name)
 check(s.targetHeightMm===undefined||s.uniformScale===undefined,'Choose uniformScale or targetHeightMm');const scale=s.uniformScale??(s.targetHeightMm===undefined?1:s.targetHeightMm/(bounds.hi[2]-bounds.lo[2]));check(finite(scale)&&scale>0,'Invalid measured scale')
 const z=bounds.lo[2]+depth/scale,band=empty()
 const h2=await scan(src,f=>{for(let i=0;i<3;i++){const a=f[i],b=f[(i+1)%3];if(a[2]<=z)include(band,a)
   if((a[2]<z&&b[2]>z)||(a[2]>z&&b[2]<z)){const t=(z-a[2])/(b[2]-a[2]);include(band,a.map((x,k)=>x+(b[k]-x)*t))}}})
 check(h2.sha256===h.sha256,'Input changed between measurement passes')
 const width=(band.hi[0]-band.lo[0])*scale,length=(band.hi[1]-band.lo[1])*scale;check(width>0&&length>0,'Empty foot band')
 return {evidence:'full-resolution source measured twice; no artistic vertices exported',width,length,sourceSha256:h.sha256,sourceUrl:s.sourceUrl,creator:s.creator,file:basename(src),facets:h.facets,sourceBounds:bounds,bandBounds:band,sourceZAtTopOfBand:z,uniformScale:scale,worldBottomZ:s.topMm-depth,mmHeight:(bounds.hi[2]-bounds.lo[2])*scale}
}
export async function build(recipe:any,dir:string,destination:string){
 check(recipe.format==='colossus-diorama-adapter/1'&&Array.isArray(recipe.seats)&&recipe.seats.length>0,'Invalid recipe')
 const W=360,D=240,T=4,S=180,usable=[245,245,245],margin=5.5,cl=recipe.clearancePerSideMm??0.2,depth=recipe.seatDepthMm??1.6
 check(finite(cl)&&cl>0&&cl<2&&finite(depth)&&depth>0&&depth<T,'Expected positive proof-coupon clearance and seat depth')
 const api=await Module();api.setup();const b=new Builder(api),keep=(s:any)=>b.keep(s),box=(x:number,y:number,z:number,w:number,d:number,h:number)=>b.box(x,y,z,w,d,h)
 const data:any[]=[];let stage:string|undefined
 try{
  try{await lstat(destination);throw Error('Destination exists')}catch(e:any){if(e.code!=='ENOENT')throw e}
  await mkdir(dirname(destination),{recursive:true});stage=await mkdtemp(join(dirname(destination),'.adapter-'))
  const components:any[]=[box(0,0,0,W,D,T)],coupons:any[]=[]
  for(let i=0;i<recipe.seats.length;i++){
   const s=recipe.seats[i];check(typeof s.name==='string'&&s.centerXY?.length===2&&s.centerXY.every(finite)&&[0,90].includes(s.zRotationDeg)&&finite(s.topMm)&&s.topMm>T+depth,'Invalid placement')
   const m=await measure(s,dir,depth),w=(s.zRotationDeg===90?m.length:m.width)+2*cl,d=(s.zRotationDeg===90?m.width:m.length)+2*cl
   let [cx,cy]=s.centerXY
   if(s.placementOriginXY!==undefined){
    check(m.bandBounds&&m.uniformScale&&s.placementOriginXY?.length===2&&s.placementOriginXY.every(finite),'Placement origin requires measured STL band')
    const bx=(m.bandBounds.lo[0]+m.bandBounds.hi[0])*m.uniformScale/2,by=(m.bandBounds.lo[1]+m.bandBounds.hi[1])*m.uniformScale/2
    cx=s.placementOriginXY[0]+(s.zRotationDeg===0?bx:-by);cy=s.placementOriginXY[1]+(s.zRotationDeg===0?by:bx)
   }
   const wall=3,lo=[cx-w/2-wall,cy-d/2-wall],hi=[cx+w/2+wall,cy+d/2+wall]
   check(lo[0]>=0&&lo[1]>=0&&hi[0]<=W&&hi[1]<=D&&(hi[0]<S||lo[0]>S),'Seat crosses perimeter or seam')
   check(!data.some(p=>lo[0]<p.supportHighXY[0]&&hi[0]>p.supportLowXY[0]&&lo[1]<p.supportHighXY[1]&&hi[1]>p.supportLowXY[1]),'Seat blocks overlap')
   const shape=(top:number,z:number,x:number,y:number)=>{const base=box(x-wall,y-wall,z,w+2*wall,d+2*wall,top-z),tool=box(x,y,top-depth,w,d,depth+1);return keep(base.subtract(tool))}
   components.push(shape(s.topMm,T-0.5,cx-w/2,cy-d/2))
   coupons.push({s:shape(T+depth,0,wall,wall),name:'seat-'+(i+1)+'-coupon'})
   data.push({name:s.name,centerXY:[cx,cy],placementOriginXY:s.placementOriginXY??null,zRotationDeg:s.zRotationDeg,topMm:s.topMm,socketFloorZ:s.topMm-depth,clearancePerSideMm:cl,pocketSizeMm:[w,d,depth],supportLowXY:lo,supportHighXY:hi,...m})
  }
  // Removable rectangular bridge across the flat seam, inserted from the top.
  // A deliberately nonlocking locating key: easier to inspect than a nominal press-fit.
  const key=[20,8,1.8],keyClearZ=0.15,seamKeyY=40,keyPocket=[key[0]+2*cl,key[1]+2*cl,key[2]+keyClearZ]
  const slot=box(S-keyPocket[0]/2,seamKeyY-keyPocket[1]/2,T-keyPocket[2],keyPocket[0],keyPocket[1],keyPocket[2]+1)
  const master=keep(b.union(components).subtract(slot))
  check(master.status()==='NoError'&&master.volume()>0,'Base union failed')
  const [right,left]=master.splitByPlane([1,0,0],S).map(keep),parts:any[]=[],extra:any[]=[]
  const save=async(s:any,name:string,where:any[])=>{
   check(s.status()==='NoError'&&!s.isEmpty()&&s.volume()>0,'Failed solid '+name)
   const worldBounds=s.boundingBox(),shift=[margin-worldBounds.min[0],margin-worldBounds.min[1],-worldBounds.min[2]],placed=keep(s.translate(shift))
   const dimensionsMm=worldBounds.max.map((x:number,i:number)=>x-worldBounds.min[i]);check(dimensionsMm.every((x:number,i:number)=>x<=usable[i]+1e-4),'Out of usable volume')
   const bytes=new Uint8Array(binaryStl(extract(placed,b),1)),filename=name+'.strict.stl';await writeFile(join(stage!,filename),bytes,{flag:'wx'})
   where.push({filename,worldBounds,plateBounds:placed.boundingBox(),plateToWorldMm:shift.map(x=>-x),dimensionsMm,facets:(bytes.length-84)/50,volumeMm3:s.volume(),sha256:sha(bytes),bytes:bytes.length,strict:true})
  }
  await save(left,'foundation-left',parts);await save(right,'foundation-right',parts)
  for(const c of coupons)await save(c.s,c.name,extra)
  await save(box(0,0,0,...key as [number,number,number]),'loose-location-key',extra)
  const rv=Math.abs(master.volume()-left.volume()-right.volume());check(rv<1e-4,'Split did not conserve volume')
  const manifest={format:'colossus-adapter-report/1',recipe:{sourceSha256:null,format:recipe.format},units:'mm; Z up; no original artwork inside STLs',sourceMeasurements:data,worldSizeMm:[W,D],seatBearingSurfaceZMm:data.map(d=>d.socketFloorZ),lipTopMm:data.map(d=>d.topMm),usableMm:usable,parts,extra,seamPlanes:[[S],[],[]],seamClearanceNominalMm:0,cutVolumeResidualMm3:rv,locationKey:{center:[S,seamKeyY],size:key,pocket:keyPocket,verticalClearanceMm:keyClearZ},clearanceQualified:false,physicalPrintVerified:false}
  await writeFile(join(stage,'report.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx'})
  await rename(stage,destination);stage=undefined;return manifest
 }finally{b.release();if(stage)await rm(stage,{recursive:true,force:true})}
}
if(import.meta.url===pathToFileURL(process.argv[1]??'').href){try{const [p,d]=process.argv.slice(2);check(p&&d,'Usage: node --import tsx adapter.mts RECIPE.json NEW_DIR');const r=await build(JSON.parse(await readFile(p,'utf8')),dirname(resolve(p)),resolve(d));console.log(r.parts.length+' strict base pieces, '+r.extra.length+' strict fit samples; no physical print')}catch(e:any){console.error(e.message);process.exitCode=1}}
