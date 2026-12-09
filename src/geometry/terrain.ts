import {EDGE_KEEP_OUT_MM,MIN_FEATURE_MM,NOZZLE_SPECS,type Tile} from './profile'
import type {Rect} from '../editor/placement'
import type {ManifoldToplevel} from 'manifold-3d'

export function mulberry32(seed:number){
 let a=seed>>>0
 return ()=>{a=(a+0x6d2b79f5)|0;let t=Math.imul(a^(a>>>15),1|a);t=(t+Math.imul(t^(t>>>7),61|t))^t;return ((t^(t>>>14))>>>0)/4294967296}
}
export function smooth(t:number){t=Math.max(0,Math.min(1,t));return t*t*(3-2*t)}
export function distanceToRect(x:number,y:number,r:Rect){return Math.hypot(Math.max(r.x0-x,0,x-r.x1),Math.max(r.y0-y,0,y-r.y1))}
export class TileTerrainField {
 readonly waves:{x:number;y:number;phase:number;weight:number}[]=[]
 readonly stamps:{x:number;y:number;r:number}[]=[]
 readonly half:number
 readonly wear:number
 readonly maxDisplacement:number
 constructor(tile:Tile){
  const rng=mulberry32(tile.seed??42);this.half=tile.size/2;this.wear=tile.wear??.55;this.maxDisplacement=NOZZLE_SPECS[tile.nozzle??'0.4mm'].maxDisplacementMm
  for(const [frequency,weight] of [[.36,.42],[.65,.29],[1.12,.18],[1.52,.11]]){const angle=rng()*2*Math.PI;this.waves.push({x:Math.cos(angle)*frequency,y:Math.sin(angle)*frequency,phase:rng()*Math.PI*2,weight})}
  if(tile.theme!=='Mud & earth')for(let i=0;i<5;i++)this.stamps.push({x:(rng()-.5)*(tile.size-30),y:(rng()-.5)*(tile.size-30),r:6+rng()*9})
 }
 displacement(x:number,y:number,surfaceZMm:number,reservedLocatorMm=0){
  const d=this.half-Math.max(Math.abs(x),Math.abs(y)),mask=smooth((d-EDGE_KEEP_OUT_MM)/8)
  if(!mask)return 0
  let sum=0
  for(const wave of this.waves){const v=Math.sin(wave.x*x+wave.y*y+wave.phase);sum+=wave.weight*(1-2*Math.abs(v))}
  sum*=.6+this.wear*1.6
  for(const c of this.stamps){const r=Math.hypot(x-c.x,y-c.y)/c.r;if(r<1)sum+=this.wear*(r<.75?-2.4*(1-(r/.75)**2):.7*Math.sin((r-.75)*4*Math.PI))}
  const down=Math.max(0,Math.min(this.maxDisplacement,surfaceZMm-MIN_FEATURE_MM-reservedLocatorMm))
  return Math.max(-down,Math.min(this.maxDisplacement,sum))*mask
 }
}
// Include each named boundary exactly, even when it falls between regular samples.
export function axis(lo:number,hi:number,pitch:number,breaks:number[]=[]){
 const cuts=[lo,...new Set(breaks.filter(x=>x>lo+1e-6&&x<hi-1e-6)),hi].sort((a,b)=>a-b),result=[lo]
 for(let i=1;i<cuts.length;i++){const a=cuts[i-1],b=cuts[i],n=Math.max(1,Math.ceil((b-a)/pitch));for(let j=1;j<n;j++)result.push(a+(b-a)*j/n);result.push(b)}
 return result
}
// Indexed top, a planar bottom fan and a consistently wound skirt form one solid.
export function gridSolid(api:ManifoldToplevel,xs:number[],ys:number[],bottom:number,height:(x:number,y:number)=>number){
 const pos:number[]=[],tri:number[]=[],nx=xs.length,ny=ys.length
 for(const y of ys)for(const x of xs)pos.push(x,y,height(x,y))
 for(let j=1;j<ny;j++)for(let i=1;i<nx;i++){const c=j*nx+i,a=c-nx-1;tri.push(a,a+1,c,a,c,c-1)}
 const ring:number[]=[]
 for(let i=0;i<nx;i++)ring.push(i)
 for(let j=1;j<ny;j++)ring.push(j*nx+nx-1)
 for(let i=nx-2;i>=0;i--)ring.push((ny-1)*nx+i)
 for(let j=ny-2;j>0;j--)ring.push(j*nx)
 const base=pos.length/3
 for(const k of ring)pos.push(pos[k*3],pos[k*3+1],bottom)
 const center=pos.length/3;pos.push((xs[0]+xs[nx-1])/2,(ys[0]+ys[ny-1])/2,bottom)
 for(let i=0;i<ring.length;i++){const j=(i+1)%ring.length;tri.push(ring[i],base+i,base+j,ring[i],base+j,ring[j],center,base+j,base+i)}
 return new api.Manifold(new api.Mesh({numProp:3,vertProperties:new Float32Array(pos),triVerts:new Uint32Array(tri)}))
}
