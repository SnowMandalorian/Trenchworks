import type {Manifold,ManifoldToplevel,Vec3} from 'manifold-3d'
import {Builder,buildTile,extract,propSolid} from './buildTile'
import {BED_MM,PLATE_SPACING_MM,LIBRARY,type Tile,type Prop} from './profile'
import {binaryStl} from './binaryStl'
import {zipSync} from 'fflate'
import {Quaternion,Vector3,Euler,MathUtils} from 'three'

interface Space{x:number;y:number;w:number;d:number}
const intersects=(a:Space,b:Space)=>a.x<b.x+b.w&&a.x+a.w>b.x&&a.y<b.y+b.d&&a.y+a.d>b.y
const contains=(a:Space,b:Space)=>b.x>=a.x&&b.y>=a.y&&b.x+b.w<=a.x+a.w&&b.y+b.d<=a.y+a.d
function takeSpace(spaces:Space[],used:Space){
 const remaining:Space[]=[]
 for(const r of spaces){
   if(!intersects(r,used)){remaining.push(r);continue}
   if(used.x>r.x)remaining.push({...r,w:used.x-r.x})
   if(used.y>r.y)remaining.push({...r,d:used.y-r.y})
   const right=used.x+used.w,top=used.y+used.d
   if(right<r.x+r.w)remaining.push({...r,x:right,w:r.x+r.w-right})
   if(top<r.y+r.d)remaining.push({...r,y:top,d:r.y+r.d-top})
 }
 return remaining.filter((r,i)=>!remaining.some((other,j)=>j!==i&&contains(other,r)&&(!contains(r,other)||j<i)))
}
// Area-weighted candidate mounting faces for sculpts with arbitrary orientation.
function printRotations(s:Manifold):Vec3[]{
 const m=s.getMesh(),pts=m.vertProperties,areas=new Map<string,{n:Vector3;area:number}>()
 const a=new Vector3(),b=new Vector3(),c=new Vector3()
 for(let i=0;i<m.triVerts.length;i+=3){
   a.fromArray(pts,m.triVerts[i]*m.numProp);b.fromArray(pts,m.triVerts[i+1]*m.numProp);c.fromArray(pts,m.triVerts[i+2]*m.numProp)
   const n=b.sub(a).cross(c.sub(a)),area=n.length();if(!area)continue
   n.normalize();const key=n.toArray().map(x=>x.toFixed(3)).join(',')
   const face=areas.get(key);if(face)face.area+=area;else areas.set(key,{n:n.clone(),area})
 }
 return [...areas.values()].sort((a,b)=>b.area-a.area).slice(0,16).map(({n})=>{
  const e=new Euler().setFromQuaternion(new Quaternion().setFromUnitVectors(n,new Vector3(0,0,-1)),'ZYX')
  return [e.x,e.y,e.z].map(MathUtils.radToDeg) as Vec3
 })
}
function flatPart(b:Builder,t:Tile,p:Prop){
 const solid=propSolid(b,p.kind,t.height,'0.2mm')
 const candidates:Vec3[]=p.kind.startsWith('import-')?printRotations(solid):[p.zone==='TRENCH_WALL'?[90,0,0]:[0,0,0]]
 for(const angles of candidates){
   const oriented=b.rot(solid,angles),bounds=oriented.boundingBox()
   const flat=b.move(oriented,[-bounds.min[0],-bounds.min[1],-bounds.min[2]])
   const mesh=extract(flat,b)
   // Require a real contact face on the lowest plane.
   const {positions:xyz,indices:ix}=mesh
   let area=0
   for(let i=0;i<ix.length;i+=3){const [a,c,d]=[ix[i]*3,ix[i+1]*3,ix[i+2]*3];if(Math.max(xyz[a+2],xyz[c+2],xyz[d+2])<.0001)area+=Math.abs((xyz[c]-xyz[a])*(xyz[d+1]-xyz[a+1])-(xyz[c+1]-xyz[a+1])*(xyz[d]-xyz[a]))/2}
   if(area<.001)continue
   try{binaryStl(mesh);return flat}catch(err){if(!p.kind.startsWith('import-'))throw err}
 }
 throw Error(LIBRARY[p.kind].label+' has no verified support-free print orientation. Choose a different sculpt or mounting face.')
}
export function propPlate(api:ManifoldToplevel,t:Tile){
 if(!t.props.length)throw Error('Place at least one part before exporting a hybrid plate.')
 const b=new Builder(api),gap=PLATE_SPACING_MM
 try{
  const parts=t.props.map(p=>{const solid=flatPart(b,t,p),box=solid.boundingBox();return {solid,w:box.max[0],d:box.max[1]}})
  parts.sort((a,b)=>Math.max(b.w,b.d)-Math.max(a.w,a.d)||b.w*b.d-a.w*a.d)
  let spaces:Space[]=[{x:0,y:0,w:BED_MM+gap,d:BED_MM+gap}]
  const placed:Manifold[]=[]
  for(const part of parts){
   let best:{space:Space;rot:boolean;score:number}|undefined
   for(const r of spaces)for(const rot of [false,true]){
    const w=(rot?part.d:part.w)+gap,d=(rot?part.w:part.d)+gap
    if(w>r.w||d>r.d)continue
    const score=(r.y+d)*BED_MM+r.x+w
    if(!best||score<best.score)best={space:{x:r.x,y:r.y,w,d},rot,score}
   }
   if(!best)throw Error('These parts do not fit on one 256 mm plate with 4 mm spacing.')
   const {rot,space}=best
   placed.push(b.move(rot?b.rot(part.solid,[0,0,90]):part.solid,[space.x+(rot?part.d:0),space.y,0]))
   spaces=takeSpace(spaces,space)
  }
  return binaryStl(extract(b.keep(api.Manifold.compose(placed)),b),parts.length)
 }finally{b.release()}
}
export function hybridZip(api:ManifoldToplevel,t:Tile,slug:string){
 const props=propPlate(api,t),base=binaryStl(buildTile(api,t,'base'))
 const archive=zipSync({[slug+'_base_04mm.stl']:new Uint8Array(base),[slug+'_props_02mm.stl']:new Uint8Array(props)},{level:1})
 return new Uint8Array(archive).buffer
}
