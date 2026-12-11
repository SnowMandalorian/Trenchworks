import type {ManifoldToplevel} from 'manifold-3d'
import type {Tile} from './profile'
import {FLOOR_MM,NOZZLE_SPECS,EDGE_KEEP_OUT_MM} from './profile'
import {footprint,type Wall,type Rect} from '../editor/placement'
import {axis,gridSolid,mulberry32,distanceToRect} from './terrain'

// Cut the visible wall face into the bank. All posts remain within the original
// inner-wall plane. Limit vertical depth change before triangulation.
export function wallPanel(api:ManifoldToplevel,t:Tile,w:Wall,step:Rect|null){
 const spec=NOZZLE_SPECS[t.nozzle??'0.4mm'],rng=mulberry32((t.seed??42)+Math.round(w.x*61+w.y*91)+w.q),style=t.wallStyle??'Timber revetment'
 const tangent=[[1,0],[0,1],[-1,0],[0,-1]][w.q],h=t.size/2,half=w.length/2
 const ends=[-half,half].map(u=>Math.max(Math.abs(w.x+tangent[0]*u),Math.abs(w.y+tangent[1]*u))>=h-.001?EDGE_KEEP_OUT_MM:1)
 const lo=-half+ends[0],hi=half-ends[1],top=t.height
 const posts:number[]=[];for(let u=lo+4;u<hi-2;u+=14+rng()*6)posts.push(u)
 const courses=[0];while(courses.at(-1)!<top)courses.push(courses.at(-1)!+4.1+rng()*2.2)
 const width=spec.minPostWidthMm*1.45,phase=rng()*6.28,wear=t.wear??.55
 const xs=axis(lo,hi,style==='Corrugated iron'?spec.corrugationPitchMm/12:1.4,posts.flatMap(u=>[u-width/2-.7,u-width/2,u+width/2,u+width/2+.7]))
 const zs=axis(0,top,.85,courses.flatMap(z=>[z-spec.plankGapMm,z,z+spec.plankGapMm]))
 const seats=t.props.filter(p=>p.zone==='TRENCH_WALL').map(p=>footprint(p,p.kind))
 const depths=new Map<number,Map<number,number>>()
 for(const u of xs){
   const x=w.x+tangent[0]*u,y=w.y+tangent[1]*u
   const postDistance=Math.min(...posts.map(p=>Math.abs(u-p)))-width/2
   const postMask=Math.max(0,Math.min(1,postDistance/.7))
   const seatMask=Math.min(1,...seats.map(r=>distanceToRect(x,y,r)/2))
   const column=zs.map(z=>{
     let relief=0
     if(style==='Corrugated iron')relief=spec.corrugationAmplitudeMm*(1+Math.sin(u*2*Math.PI/spec.corrugationPitchMm+phase))
     else if(style==='Weathered concrete'){
       const seam=Math.abs(((u-lo+9)%20)-10),chip=Math.max(0,1-seam/3)*Math.max(0,1-Math.abs(z-top+3)/3)
       relief=spec.minGrooveMm*Math.max(0,1-seam/1.4)+wear*1.3*chip
     }else{
       const tilt=wear*.32*Math.sin(u*.12+phase)
       const seam=Math.min(...courses.map(v=>Math.abs(z-v-tilt)))
       relief=.3+.20*Math.sin(Math.floor(z/5)*2+phase)+spec.minGrooveMm*Math.max(0,1-seam/(spec.plankGapMm+.35))
     }
     let depth=(.18+postMask*(.7+relief))*Math.min(1,(u-lo)/1.2,(hi-u)/1.2,seatMask)
     if(step&&distanceToRect(x,y,step)<.1)depth*=Math.min(1,Math.max(0,(z-12)/3))
     return Math.max(0,Math.min(depth,z*.82,(top-z)*.82))
   })
   for(let i=1;i<zs.length;i++)column[i]=Math.min(column[i],column[i-1]+.86*(zs[i]-zs[i-1]))
   for(let i=zs.length-2;i>=0;i--)column[i]=Math.min(column[i],column[i+1]+.86*(zs[i+1]-zs[i]))
   depths.set(u,new Map(zs.map((z,i)=>[z,column[i]])))
 }
 const cutter = gridSolid(api, xs, zs, -.2, (u, height) => depths.get(u)!.get(height)!)
 try {
   // Local axes are (along wall, height above floor, depth into bank).
   // Bevel only the tooling allowance in front of the wall. Its lower cap
   // would otherwise coincide with the floor and leave slivers after subtraction.
   return cutter.trimByPlane([0, 1, 1], 0)
 } finally {
   cutter.delete()
 }
}
