// Local, display-only shape clue. Never a source fingerprint.
export function buildVisualSketch(p: Float32Array,bounds: {min:readonly number[];max:readonly number[]}) {
  const d=bounds.max.map((m,i)=>m-bounds.min[i])
  if(p.length<90||(d.length!==3||!d.every(v=>Number.isFinite(v)&&v>0))) return
  const grid=new Uint8Array(192)
  const cell=(i:number,j:number)=>Math.max(0,Math.min(7,Math.floor((p[i+j]-bounds.min[j])*8/d[j])))
  const step=3*Math.ceil(p.length/(3*512))
  for(let i=0;i+2<p.length;i+=step) {
    const x=cell(i,0),y=cell(i,1),z=cell(i,2)
    grid[x+8*y]=grid[64+y+8*z]=grid[128+x+8*z]=1
  }
  return grid
}
