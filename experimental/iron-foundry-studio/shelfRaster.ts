import type { ShelfAsset } from './storage'

export const width = 384, height = 216

/** Shaded, two-sided orthographic preview. Only accepts the bounded viewport
 * sample; intentionally knows nothing about blobs, storage, or export. */
export function raster({preview: p, bounds}: Pick<ShelfAsset,'preview'|'bounds'>) {
  const [x0,y0,z0] = bounds.min.map((v,i) => (v+bounds.max[i])/2)
  const [dx,dy,dz] = bounds.max.map((v,i) => v-bounds.min[i])
  // Rotate into an orthonormal frame with an elevated camera. Scale with the
  // complete bounds so rare, omitted facets never alter the apparent angle.
  const k = Math.min((width-20)/(.8*dx+.6*dy), (height-20)/(.3*dx+.4*dy+Math.sqrt(.75)*dz))
  const pixels = new Uint8ClampedArray(width*height*4)
  const depth = new Float32Array(width*height).fill(-Infinity)
  const a = new Float64Array(9)
  for (let i=0; i+8<p.length; i+=9) {
    for (let j=0; j<9; j+=3) {
      const x=(p[i+j]-x0)*k, y=(p[i+j+1]-y0)*k, z=(p[i+j+2]-z0)*k
      a[j] = .8*x+.6*y+width/2
      a[j+1] = .3*x-.4*y-Math.sqrt(.75)*z+height/2
      a[j+2] = Math.sqrt(.75)*(.6*x-.8*y)+.5*z
    }
    const u=a[3]-a[0], v=a[4]-a[1], w=a[5]-a[2]
    const q=a[6]-a[0], r=a[7]-a[1], s=a[8]-a[2]
    const area=u*r-v*q
    if (!area) continue
    const left=Math.max(0,Math.ceil(Math.min(a[0],a[3],a[6])))
    const right=Math.min(width-1,Math.floor(Math.max(a[0],a[3],a[6])))
    const top=Math.max(0,Math.ceil(Math.min(a[1],a[4],a[7])))
    const bottom=Math.min(height-1,Math.floor(Math.max(a[1],a[4],a[7])))
    if (left>right || top>bottom) continue
    const nx=v*s-w*r, ny=w*q-u*s
    const key = Math.sign(area)*(-.48*nx-.68*ny+.55*area)/Math.hypot(nx,ny,area)
    const tone = 92 + 139*Math.max(0,key) + 27*Math.min(0,key)
    for (let y=top; y<=bottom; y++) for (let x=left; x<=right; x++) {
      const f=((x-a[0])*r-(y-a[1])*q)/area
      const g=((y-a[1])*u-(x-a[0])*v)/area
      if (f< -1e-8 || g< -1e-8 || f+g>1.00000001) continue
      const at=y*width+x, z=Math.fround(a[2]+w*f+s*g)
      if (z<=depth[at]) continue
      depth[at]=z
      pixels[at*4]=tone
      pixels[at*4+1]=tone*.92
      pixels[at*4+2]=tone*.79
      pixels[at*4+3]=255
    }
  }
  return pixels
}
