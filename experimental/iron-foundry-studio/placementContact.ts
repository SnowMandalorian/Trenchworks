// Placement only. Never use these measurements as a solid or export validator.
type XY = [number, number]
type XYZ = [number, number, number]
type Piece = {id:string; hash:string; position:XYZ; rotation:number; mirror:boolean; scale:number}
export type WallSource = {triangles:number; positions:Float32Array; bounds:{min:XYZ; max:XYZ}}
type Prism = {floor:number; roof:number; faces:XY[][]}
export type Contact = {
  state:'apart'|'near'|'touching'|'overlapping'|'unknown'
  gap?:number
  snap?:XYZ
}
const EPS = 1e-7 // Numerical tolerance, millimetres. Not nozzle clearance.
const REACH = 3 // mm, only a deliberate click can move the selection
const unknown:Contact = {state:'unknown'}
const dot = (a:XY,b:XY)=>a[0]*b[0]+a[1]*b[1]
const sub = (a:XY,b:XY):XY=>[a[0]-b[0],a[1]-b[1]]
const norm2 = (a:XY)=>dot(a,a)
const cache = new WeakMap<WallSource, Prism|null>()

// Prove a vertical extrusion from complete STL triangles. A label such as
// "wall" or a pair of overlapping boxes is never sufficient. Supports holes,
// offsets and concave footprints. Bounded work; reject samples and open caps.
export function extract(asset:WallSource):Prism|null {
  const {positions:v,triangles:n,bounds:{min,max}}=asset
  if(n < 8 || n > 256 || n*9 !== v.length || !v.every(Number.isFinite) ||
    !min.every((x,i)=>max[i]>x && Number.isFinite(max[i]-x)))return null
  const floor=min[2],roof=max[2], faces:XY[][]=[]
  const edges=new Set<string>(), sides=new Set<string>()
  let area=0
  for(let i=0;i<v.length;i+=9){
    const p:XYZ[]=[]
    for(let j=i;j<i+9;j+=3){
      const pt:XYZ=[v[j],v[j+1],v[j+2]]
      if((pt[2]!==floor && pt[2]!==roof) || pt.some((x,k)=>x<min[k]||x>max[k]))return null
      p.push(pt)
    }
    const xy=p.map(([x,y]):XY=>[x,y])
    const [a,b,c]=xy, ab=sub(b,a),ac=sub(c,a)
    const twice=ab[0]*ac[1]-ab[1]*ac[0]
    const cap=p.every(t=>t[2]===p[0][2])
    if(cap){
      if(p[0][2]===roof){
        if(twice<=0)return null
        faces.push(xy)
      }else if(twice>=0)return null
      area+=twice
    }else{
      // Each side is two triangles of a vertical rectangle, one edge at
      // each level. No tapered walls or hidden horizontal overhangs.
      if(new Set(xy.map(String)).size!==2)return null
    }
    for(let j=0;j<3;j++){
      const k=(j+1)%3, key=p[j]+'>'+p[k]
      if(edges.has(key) || String(p[j])===String(p[k]))return null
      edges.add(key)
      if(!cap && p[j][2]===p[k][2]){
        const pair=xy[j]+'>'+xy[k], reverse=xy[k]+'>'+xy[j]
        if(!sides.delete(reverse))sides.add(pair)
      }
    }
  }
  for(const key of edges){
    const [a,b]=key.split('>')
    if(!edges.has(b+'>'+a))return null
  }
  if(!faces.length || sides.size || Math.abs(area)>EPS)return null
  return {floor,roof,faces}
}

function world(piece:Piece,asset:WallSource):Prism|null {
  if(!piece.position.every(Number.isFinite) || !Number.isFinite(piece.rotation) ||
    !(piece.scale>=.01 && piece.scale<=100) || asset.triangles*9!==asset.positions.length)return null
  if(!cache.has(asset))cache.set(asset,extract(asset))
  const p=cache.get(asset)
  if(!p)return null
  const [tx,ty,tz]=piece.position, r=piece.rotation*Math.PI/180
  const cs=Math.cos(r)*piece.scale,sn=Math.sin(r)*piece.scale
  const faces=p.faces.map(tri=>tri.map(([x,y]):XY=>{
    if(piece.mirror)x=-x
    return [tx+x*cs-y*sn,ty+x*sn+y*cs]
  }))
  const floor=tz+piece.scale*p.floor,roof=tz+piece.scale*p.roof
  if(!Number.isFinite(roof-floor) || roof-floor<EPS || faces.some(tri=>tri.some((a,i)=>
    !a.every(Number.isFinite) || norm2(sub(a,tri[(i+1)%3]))<EPS*EPS)))return null
  return {floor,roof,faces}
}

function normal(a:XY,b:XY):XY {
  const [x,y]=sub(b,a),n=Math.hypot(x,y)
  return [-y/n,x/n]
}
function project(t:XY[],axis:XY):XY {
  let lo=Infinity,hi=-Infinity
  for(const v of t){const d=dot(v,axis);lo=Math.min(d,lo);hi=Math.max(d,hi)}
  return [lo,hi]
}

// Strict interior overlap needs positive span on every separating axis.
function intersects(a:XY[],b:XY[]){
  for(const t of [a,b])for(let i=0;i<3;i++){
    const axis=normal(t[i],t[(i+1)%3])
    const [al,ah]=project(a,axis),[bl,bh]=project(b,axis)
    if(ah-bl<=EPS || bh-al<=EPS)return false
  }
  return true
}

// Closest point on the perimeter, for exact wall, edge and corner distances.
function toEdge(p:XY,a:XY,b:XY):XY {
  const u=sub(b,a), t=Math.min(1,Math.max(0,dot(sub(p,a),u)/norm2(u)))
  return [a[0]+t*u[0]-p[0],a[1]+t*u[1]-p[1]]
}
function horizontal(a:Prism,b:Prism){
  let delta:XY=[Infinity,Infinity]
  for(const x of a.faces)for(const y of b.faces){
    if(intersects(x,y))return {inside:true,delta:[0,0] as XY}
    for(let i=0;i<3;i++)for(let j=0;j<3;j++){
      const f=toEdge(x[i],y[j],y[(j+1)%3])
      if(norm2(f)<norm2(delta))delta=f
      const r=toEdge(y[j],x[i],x[(i+1)%3])
      if(norm2(r)<norm2(delta))delta=[-r[0],-r[1]]
    }
  }
  return {inside:false,delta}
}

// A short horizontal slide can also pull slightly intersecting walls flush.
// Verify that the proposed final pose touches, rather than trusting hulls.
function separate(a:Prism,b:Prism):XY|undefined {
  const av=a.faces.flat(),bv=b.faces.flat()
  let best:XY|undefined
  for(const t of [...a.faces,...b.faces])for(let i=0;i<3;i++){
    const axis=normal(t[i],t[(i+1)%3])
    const [al,ah]=project(av,axis),[bl,bh]=project(bv,axis)
    for(const d of [bl-ah,bh-al])if(Math.abs(d)<=REACH && (!best || d*d<norm2(best))){
      best=[axis[0]*d,axis[1]*d]
    }
  }
  return best
}

export function placementContact(p:Piece,asset:WallSource,q:Piece,target:WallSource,offer=true):Contact {
  if(p.id===q.id || p.hash===undefined || q.hash===undefined)return unknown
  const a=world(p,asset),b=world(q,target)
  if(!a || !b || a.faces.length*b.faces.length>1024)return unknown
  const {inside,delta}=horizontal(a,b)
  const dz=Math.max(b.floor-a.roof,0)-Math.max(a.floor-b.roof,0)
  const overlaps=inside && a.roof-b.floor>EPS && b.roof-a.floor>EPS
  const gap=Math.hypot(...delta,dz)
  if(!Number.isFinite(gap))return unknown
  if(!overlaps && gap<=EPS)return {state:'touching',gap:0}
  if(gap>REACH)return {state:'apart',gap}
  const result:Contact=overlaps ? {state:'overlapping'} : {state:'near',gap}
  const slide=overlaps ? offer && separate(a,b) : delta
  // Never sink an object under the table or lift one into a ceiling.
  if(offer && slide && dz<=EPS && a.floor+dz>=-EPS){
    const position:XYZ=[p.position[0]+slide[0],p.position[1]+slide[1],p.position[2]+dz]
    if(placementContact({...p,position},asset,q,target,false).state==='touching')result.snap=position
  }
  return result
}
