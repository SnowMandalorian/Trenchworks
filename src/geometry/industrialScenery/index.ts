// Original miniature scenic meshes. XY centered, Z-up millimeters, flat mounting face.
import type { ManifoldToplevel } from 'manifold-3d'
import { Builder, extract } from '../buildTile'
import { binaryStl } from '../binaryStl'

export type IndustrialSpec =
  | { kind: 'louver-box'; widthMm: number }
  | { kind: 'kiln-stack'; heightMm: number }

export const industrialExamples: readonly IndustrialSpec[] = [
  {kind:'louver-box',widthMm:16}, {kind:'kiln-stack',heightMm:14},
]
function bounded(value:number, min:number, max:number) {
  if(!Number.isFinite(value)||value<min||value>max) throw new RangeError('Dimension must be between '+min+' and '+max+' mm.')
  return value
}

export function industrialMesh(api:ManifoldToplevel,spec:IndustrialSpec) {
  const b=new Builder(api)
  try {
    if(spec.kind==='louver-box') {
      const w=bounded(spec.widthMm,12,20), d=9
      const foot=b.box(-w/2,-d/2,0,w,d,1.8)
      const body=b.box(-w/2+.7,-d/2+.7,1.5,w-1.4,d-1.4,2.8)
      const ribs=[]
      // X/Z cross-section of raised pitched vanes. Their complete bases land on the housing.
      const count=Math.floor((w-2)/2.5),pitch=(w-2)/count
      for(let i=0;i<count;i++) {
        const rib=b.prism([[0,0],[1.5,0],[1.5,1.2],[1.0,1.2]],d-2)
        ribs.push(b.move(b.rot(rib,[90,0,0]),[-w/2+1+i*pitch,(d-2)/2,4.1]))
      }
      return extract(b.mark(b.union([foot,body,...ribs]),'metal'),b)
    }
    const h=bounded(spec.heightMm,12,18)
    // Octagonal ceramic stack and flared cap, a blind flue rather than a thin tube.
    const frustum=(z:number,height:number,r:number,rTop:number,n:number)=>
      b.move(b.keep(api.Manifold.cylinder(height,r,rTop,n)),[0,0,z])
    const solid=b.union([
      b.box(-4.8,-4.8,0,9.6,9.6,2),
      frustum(1.7,1.9,4.6,3.8,8),
      frustum(3.4,h-6.1,3.8,2.9,8),
      frustum(h-2.9,1.4,2.9,3.85,8),
      frustum(h-1.5,1.5,3.85,3.85,8),
    ])
    return extract(b.mark(b.cut(solid,[frustum(h-3,3.5,1.45,1.45,8)]),'concrete'),b)
  } finally {b.release()}
}
export const industrialStl=(api:ManifoldToplevel,spec:IndustrialSpec)=>binaryStl(industrialMesh(api,spec))
