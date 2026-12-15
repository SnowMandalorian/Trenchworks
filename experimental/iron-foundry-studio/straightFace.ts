// Only exact axis-aligned supporting planes from complete sources; no proxy.
type V=[number,number,number]
type P=[number,number]
type Face={axis:0|1;side:-1|1;at:number;minPatch:number;tris:P[][]}
type Piece={position:V;rotation:number;scale:number;mirror:boolean}
const cross=(a:P,b:P,c:P)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])
export function supportingFaces(low:V,high:V,scan:(fn:(t:ArrayLike<number>)=>void)=>void):Face[]{
  if (!low.every((x,i)=>Number.isFinite(x+high[i]) && high[i]>x)) return []
  const faces:Face[]=[]
  for(const axis of [0,1] as const)for(const side of [-1,1] as const)
    faces.push({axis,side,at:(side===1?high:low)[axis],minPatch:Math.max(4,0.03*(high[1-axis]-low[1-axis])*(high[2]-low[2])),tris:[]})
  // Keep a deterministic bounded subset of largest actual patches. Missing
  // triangles can cause a refusal, never a false proof of face contact.
  scan(t=>{
    for(const f of faces){
      const a=f.axis,b=1-a
      if(t[a]!==f.at||t[a+3]!==f.at||t[a+6]!==f.at)continue
      const tri:P[]=[[t[b],t[2]],[t[b+3],t[5]],[t[b+6],t[8]]]
      const area=cross(...tri as [P,P,P])
      if(Math.abs(area)<2)continue
      if(area<0)tri.reverse()
      const list=f.tris
      if(list.length===24&&Math.abs(area)<=cross(...list[23] as [P,P,P]))continue
      list.push(tri);list.sort((x,y)=>cross(...y as [P,P,P])-cross(...x as [P,P,P]))
      if(list.length>24)list.pop()
    }
  })
  return faces.filter(f=>f.tris.length)
}
function world(p:Piece,f:Face){
  if(!p.position.every(x=>Number.isFinite(x)&&Math.abs(x)<1e6)||!(p.scale>=.01&&p.scale<=100)||
      !Number.isSafeInteger(p.rotation/90))return
  function xy(x:number,y:number):P{
    if(p.mirror)x=-x
    switch(((p.rotation/90)%4+4)%4){case 1:return [-y,x];case 2:return [-x,-y];case 3:return [y,-x];default:return [x,y]}
  }
  const n=xy(f.axis===0?f.side:0,f.axis===1?f.side:0)
  const axis=(n[0]===0?1:0), side=n[axis], b=1-axis
  function proj(u:number):P{return f.axis===0?xy(f.at,u):xy(u,f.at)}
  const at=p.position[axis]+p.scale*proj(0)[axis]
  const tris=f.tris.map(tri=>{
    const res=tri.map(([u,z]):P=>[p.position[b]+p.scale*proj(u)[b],p.position[2]+p.scale*z])
    if(cross(...res as [P,P,P])<0)res.reverse()
    return res
  })
  return {axis,side,at,tris,minPatch:p.scale*p.scale*f.minPatch}
}
export function intersectionArea(a:P[],b:P[]){
  let poly=a
  for(let j=0;j<3;j++){
    const u=b[j],v=b[(j+1)%3], out:P[]=[]
    for(let i=0;i<poly.length;i++){
      const x=poly[i],y=poly[(i+1)%poly.length],cx=cross(u,v,x),cy=cross(u,v,y)
      if(cx>=0)out.push(x)
      if((cx<0)!==(cy<0)){
        const d=cx/(cx-cy)
        out.push([x[0]+d*(y[0]-x[0]),x[1]+d*(y[1]-x[1])])
      }
    }
    poly=out
  }
  return poly.slice(2).reduce((sum,q,i)=>sum+cross(poly[0],poly[i+1],q),0)/2
}
export function supportingContact(p:Piece,af:Face[],q:Piece,bf:Face[],offer:boolean){
  const options:{state:'near'|'touching';gap:number;snap?:V}[]=[]
  for(const fa of af){
    const a=world(p,fa);if(!a)continue
    for(const fb of bf){
      const b=world(q,fb)
      if(!b||a.axis!==b.axis||a.side===b.side)continue
      const delta=b.at-a.at,gap=delta*a.side
      // Deliberately do not offer a route out of an existing overlap.
      if(gap<0||gap>3)continue
      // Actual common patch area, not a projected bounding rectangle.
      if(!a.tris.some(x=>b.tris.some(y=>intersectionArea(x,y)>=Math.max(4,a.minPatch,b.minPatch))))continue
      const position:V=[...p.position];position[a.axis]+=delta
      // Rounding may leave a sub-nm gap but must not introduce penetration.
      const moved=world({...p,position},fa)
      if(!moved||(b.at-moved.at)*a.side<0||Math.abs(b.at-moved.at)>1e-7)continue
      options.push(gap<=1e-7?{state:'touching',gap:0}:{state:'near',gap,snap:offer?position:undefined})
    }
  }
  if(options.length!==1)return
  return options[0]
}
