// Original 28–32 mm tabletop scenery: two produce chests on a clipped skid,
// with a smaller return box stacked above one chest. All dimensions are miniature mm.
import type {ManifoldToplevel} from 'manifold-3d'
import {Builder,extract} from '../buildTile'
import {binaryStl} from '../binaryStl'

export interface OrchardSpec {width:14|16|18;stack:'left'|'right'}
export const orchardSample:OrchardSpec={width:14,stack:'left'}
export function orchardStl(api:ManifoldToplevel,spec:OrchardSpec=orchardSample){
 if(![14,16,18].includes(spec.width)||!['left','right'].includes(spec.stack))throw RangeError('Use a 14, 16 or 18 mm miniature skid and a left or right stack.')
 const b=new Builder(api)
 try{
  // Work in a 16 mm master, keeping the bottom face uninterrupted for placement.
  const parts=[b.prism([[-7.4,-4.8],[7.4,-4.8],[8,-4.2],[8,4.2],[7.4,4.8],[-7.4,4.8],[-8,4.2],[-8,-4.2]],1.05)]
  const chest=(x:number,y:number,z:number,w:number,d:number,h:number)=>{
   // Corner staves stand proud of the front and rear boards. Narrow vertical
   // joints reach the lid rather than leaving unsupported horizontal shelves.
   const x0=x-w/2,y0=y-d/2
   const body=b.box(x0,y0,z,w,d,h),cuts=[]
   for(const t of [.34,.66]){
    const xx=x0+w*t
    cuts.push(b.box(xx-.18,y0-.25,z-.1,.36,.47,h+.2),b.box(xx-.18,y0+d-.22,z-.1,.36,.47,h+.2))
   }
   // Recessed lid-board seams, stopped before the edges.
   for(const t of [.33,.67])cuts.push(b.box(x0+.3,y0+d*t-.16,z+h-.24,w-.6,.32,.4))
   parts.push(b.cut(body,cuts))
   // Two integral packing bands: return vertically to the skid or lower lid.
   // Their rectangular rail deliberately starts in the supporting surface.
   for(const t of [.15,.85])parts.push(b.box(x0+w*t-.33,y0-.23,z,.66,d+.46,h+.26))
  }
  chest(-3.8,0,.94,7.1,7.65,3.15);chest(3.55,.12,.94,6.6,7.25,2.55)
  // Stand inside the lower lid, clear of its grooves and edges. Small overlap
  // makes the return box and lower chest a single scenic casting.
  const left=spec.stack==='left'
  chest(left?-3.8:3.55,left?.32:-.1,left?3.72:3.12,4.65,4.64,2.65)
  const whole=b.union(parts),scale=spec.width/16
  return binaryStl(extract(b.mark(b.keep(whole.scale([scale,scale,scale])),'wood'),b))
 }finally{b.release()}
}
