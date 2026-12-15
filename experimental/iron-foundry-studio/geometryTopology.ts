import { bounds, decode, inspect, type Mesh } from '../../src/foundry/mesh'
import { binaryCount, STUDIO_SOLID_FACES } from './geometryContract'

// Exact Float32 positions, including signed-zero equivalence. Adapted from the
// Iron Colossus browser index. No epsilon welding, dropped facets or mesh.merge().
function mix(value: number) {
  value = Math.imul(value ^ (value >>> 16), 0x7feb352d)
  value = Math.imul(value ^ (value >>> 15), 0x846ca68b)
  return value ^ (value >>> 16)
}
class PointIndex {
  private table: Uint32Array
  private p = new Float32Array(3)
  private bits = new Int32Array(this.p.buffer)
  size = 0
  constructor(readonly points: Float32Array) {
    this.table = new Uint32Array(2 ** Math.ceil(Math.log2(points.length / 3 * 1.5)))
  }
  id(x: number, y: number, z: number, add = true): number {
    if (!Number.isFinite(x + y + z)) throw Error('Non-finite STL coordinate.')
    this.p[0] = x || 0
    this.p[1] = y || 0
    this.p[2] = z || 0
    const b = this.bits, mask = this.table.length - 1
    let j = mix(Math.imul(b[0], 73856093) ^ Math.imul(b[1], 19349663) ^ Math.imul(b[2], 83492791)) & mask
    while (this.table[j]) {
      const i = this.table[j] - 1, k = 3 * i
      if (this.points[k] === x && this.points[k + 1] === y && this.points[k + 2] === z) return i
      j = (j + 1) & mask
    }
    if (!add) throw Error('Kernel changed a source vertex. No edit committed.')
    const id = this.size++
    this.table[j] = id + 1
    this.points.set(this.p, 3 * id)
    return id
  }
}

export async function readSource(bytes: ArrayBuffer): Promise<Mesh> {
  const n = binaryCount(bytes)
  if (!n) return decode('source.stl', bytes)
  if (n > STUDIO_SOLID_FACES) throw Error('Studio solid face budget exceeded.')
  const data = new DataView(bytes), ix = new Uint32Array(n * 3)
  const index = new PointIndex(new Float32Array(n * 9))
  for (let i = 0; i < n; i++) {
    const o = 84 + 50 * i
    for (let j = 0; j < 3; j++) {
      if (!Number.isFinite(data.getFloat32(o + 4 * j, true))) throw Error('Non-finite facet normal.')
      const k = o + 12 + j * 12
      ix[3 * i + j] = index.id(data.getFloat32(k, true), data.getFloat32(k + 4, true), data.getFloat32(k + 8, true))
    }
  }
  return { positions: index.points.slice(0, index.size * 3), indices: ix, groups: [] }
}

const next = (h: number) => h % 3 === 2 ? h - 2 : h + 1

// Half-edge table, keyed by exact sorted vertex pair. Holds both directions
// via one entry and its twin. Also checks a single connected fan at each vertex.
function pairEdges(ix: Uint32Array, vertexCount: number, permitFlipped = false) {
  const table = new Uint32Array(2 ** Math.ceil(Math.log2(ix.length)))
  const twin = new Int32Array(ix.length).fill(-1)
  const mask = table.length - 1
  function slot(a: number, b: number) {
    const u = Math.min(a, b), v = Math.max(a, b)
    let j = mix(Math.imul(u, 73856093) ^ Math.imul(v, 19349663)) & mask
    while (table[j]) {
      const h = table[j] - 1, x = ix[h], y = ix[next(h)]
      if ((x === u && y === v) || (x === v && y === u)) break
      j = (j + 1) & mask
    }
    return j
  }
  for (let h = 0; h < ix.length; h++) {
    const a = ix[h], b = ix[next(h)]
    if (a === b || a >= vertexCount) throw Error('Degenerate or invalid triangle index.')
    const j = slot(a, b)
    if (!table[j]) table[j] = h + 1
    else {
      const other = table[j] - 1
      if (twin[other] !== -1 || (!permitFlipped && ix[other] === a))
        throw Error('Non-manifold edge, duplicate face or inconsistent winding.')
      if (ix[next(next(other))] === ix[next(next(h))]) throw Error('Coincident duplicate triangles.')
      twin[h] = other
      twin[other] = h
    }
  }
  if (twin.includes(-1)) throw Error('Open edge. Only closed solids can be used here.')
  return { table, slot, twin }
}

function topology(ix: Uint32Array, vertexCount: number, nested?: Mesh) {
  const { table, slot, twin } = pairEdges(ix, vertexCount)
  const seen = new Uint8Array(ix.length), vertices = new Uint8Array(vertexCount)
  for (let h = 0; h < ix.length; h++) {
    if (seen[h]) continue
    if (vertices[ix[h]]) throw Error('Non-manifold vertex where separate surfaces touch.')
    vertices[ix[h]] = 1
    let k = h
    do {
      seen[k] = 1
      k = next(twin[k])
    } while (k !== h)
  }
  const faces = ix.length / 3, pending = new Uint32Array(faces)
  seen.fill(0)
  seen[0] = 1
  let count = 1
  for (let head = 0; head < count; head++) {
    for (let j = 0; j < 3; j++) {
      const f = Math.floor(twin[3 * pending[head] + j] / 3)
      if (!seen[f]) {
        seen[f] = 1
        pending[count++] = f
      }
    }
  }
  if (count !== faces) {
    if (!nested) throw Error('This edit needs one connected shell. Multiple surfaces may be sealed cavities or loose pieces. Try editing the original parts before joining.')
    const shells=[pending.slice(0,count)]
    for(let i=0;i<faces;i++)if(!seen[i]){
      if(shells.length>=32)throw Error('Too many shells to verify containment.')
      let end=1
      pending[0]=i
      seen[i]=1
      for(let k=0;k<end;k++)for(let j=0;j<3;j++){
        const t=Math.floor(twin[3*pending[k]+j]/3)
        if(!seen[t]){seen[t]=1;pending[end++]=t}
      }
      shells.push(pending.slice(0,end))
    }
    checkCavities(nested,shells)
  }
  return (a: number, b: number) => {
    const h = table[slot(a, b)] - 1
    return h < 0 ? -1 : ix[h] === a ? h : twin[h]
  }
}

function volumeSixths(mesh: Mesh) {
  const { positions: p, indices: ix } = mesh
  let sum = 0, correction = 0
  for (let i = 0; i < ix.length; i += 3) {
    const a = ix[i] * 3, b = ix[i + 1] * 3, c = ix[i + 2] * 3
    const x = p[b] - p[a], y = p[b + 1] - p[a + 1], z = p[b + 2] - p[a + 2]
    const u = p[c] - p[a], v = p[c + 1] - p[a + 1], w = p[c + 2] - p[a + 2]
    const nx = y * w - z * v, ny = z * u - x * w, nz = x * v - y * u
    if (!(nx || ny || nz)) throw Error('Zero-area or collapsed facet. No repair applied.')
    const delta = nx * (p[a] - p[0]) + ny * (p[a + 1] - p[1]) + nz * (p[a + 2] - p[2]) - correction
    const total = sum + delta
    correction = (total - sum) - delta
    sum = total
  }
  if (!Number.isFinite(sum) || sum === 0) throw Error('Expected finite nonzero volume. Check winding and scale.')
  return sum
}

export function signedVolume(mesh: Mesh) {
  const sum = volumeSixths(mesh)
  if (sum < 0) throw Error('Expected positive volume. Check winding and scale.')
  return sum / 6
}

// Explicit winding operation only. Propagate orientation over paired edges;
// closed, orientable, connected input is mandatory. Never move a vertex,
// drop a face, fill a hole, merge islands, or mutate the supplied mesh.
export function orientClosedShell(source: Mesh, acceptConsistent=false): Mesh {
  const ix = source.indices.slice(), faces = ix.length / 3
  const { twin } = pairEdges(ix, source.positions.length / 3, true)
  const flipped = new Int8Array(faces).fill(-1), queue = new Uint32Array(faces)
  flipped[0] = 0
  let count = 1
  for (let head = 0; head < count; head++) {
    const face = queue[head]
    for (let j = 0; j < 3; j++) {
      const h = 3 * face + j, t = twin[h], other = Math.floor(t / 3)
      const required = flipped[face] ^ Number(ix[h] === ix[t])
      if (flipped[other] === -1) {
        flipped[other] = required
        queue[count++] = other
      } else if (flipped[other] !== required) {
        throw Error('This shell cannot be oriented consistently. No repair applied.')
      }
    }
  }
  if (count !== faces) throw Error('Fix face winding requires just one connected closed shell.')
  const reverse = (i: number) => {
    const k = 3 * i + 1, tmp = ix[k]
    ix[k] = ix[k + 1]
    ix[k + 1] = tmp
  }
  for (let i = 0; i < faces; i++) if (flipped[i]) reverse(i)
  const result = { positions: source.positions.slice(), indices: ix, groups: [] }
  if (volumeSixths(result) < 0) {
    for (let i = 0; i < faces; i++) reverse(i)
  } else if (!acceptConsistent && flipped.indexOf(1) < 0) {
    throw Error('Face winding is already consistent and outward. No repair needed.')
  }
  return result
}

// Only after the full crossing check. A disjoint connected shell lies
// entirely on one side, so one witness per shell suffices. Sum oriented
// solid angles and reject any ambiguous winding or nested island.
function checkCavities(m:Mesh,shells:Uint32Array[]){
  const {positions:p,indices:f}=m
  const integral=(shell:Uint32Array,at:number,volume=false)=>{
    let sum=0
    for(const face of shell){
      const a=3*f[3*face],b=3*f[3*face+1],c=3*f[3*face+2]
      const x=p[a]-p[at],y=p[a+1]-p[at+1],z=p[a+2]-p[at+2]
      const u=p[b]-p[at],v=p[b+1]-p[at+1],w=p[b+2]-p[at+2]
      const h=p[c]-p[at],i=p[c+1]-p[at+1],j=p[c+2]-p[at+2]
      const det=x*(v*j-w*i)+y*(w*h-u*j)+z*(u*i-v*h)
      if(volume){sum+=det;continue}
      const A=Math.hypot(x,y,z),B=Math.hypot(u,v,w),C=Math.hypot(h,i,j)
      sum+=Math.atan2(det,A*B*C+(x*u+y*v+z*w)*C+(x*h+y*i+z*j)*B+(u*h+v*i+w*j)*A)
    }
    return volume?sum/6:sum/(2*Math.PI)
  }
  const sample=(s:Uint32Array)=>3*f[s[0]*3]
  const positive=shells.filter(s=>integral(s,sample(s),true)>0)
  if(positive.length!==1)throw Error('Separate loose pieces before editing. Expected one outer solid.')
  const outer=positive[0]
  for(const s of shells)if(s!==outer){
    if(!(integral(s,sample(s),true)<0))throw Error('Uncertain cavity orientation.')
    for(const t of shells)if(s!==t && !(Math.abs(integral(t,sample(s))-(t===outer?1:0))<1e-6))
      throw Error('Could not prove the inner surfaces are enclosed cavities.')
  }
}

export function audit(mesh: Mesh, allowCavities=false) {
  const { positions: p, indices: ix } = mesh
  const volume = signedVolume(mesh)
  const edge = topology(ix, p.length / 3, allowCavities ? mesh : undefined)
  // Same limited crossing test as Foundry. No exhaustive self-intersection claim.
  if (ix.length <= 600 * 3 && inspect(mesh).report.crossing?.length)
    throw Error('Intersecting source or output triangles.')
  const points = new PointIndex(p)
  for (let i = 0; i < p.length; i += 3)
    if (points.id(p[i], p[i + 1], p[i + 2]) !== i / 3)
      throw Error('Distinct source vertices collapsed at this scale or position.')
  // Match every oriented facet (cyclic permutation allowed), not just the count.
  function compare(other: Mesh) {
    const o = other.positions, f = other.indices
    if (ix.length !== f.length) throw Error('Kernel changed the source face count. No edit committed.')
    const ids = new Uint32Array(o.length / 3), matched = new Uint8Array(ix.length / 3)
    for (let i = 0; i < o.length; i += 3) ids[i / 3] = points.id(o[i], o[i + 1], o[i + 2], false)
    for (let i = 0; i < f.length; i += 3) {
      const h = edge(ids[f[i]], ids[f[i + 1]])
      const face = Math.floor(h / 3)
      if (h < 0 || matched[face] || ix[next(next(h))] !== ids[f[i + 2]])
        throw Error('Kernel changed source triangles or winding. No edit committed.')
      matched[face] = 1
    }
  }
  // Protect whole source triangles strictly inside the retained slab. For a
  // flattened result the sole additional transform is a Z translation; round
  // once to the exact Float32 value the output STL must contain.
  function retained(source: Mesh, low: number, high: number, dz: number) {
    const p0 = source.positions, f0 = source.indices
    const mapped = new Int32Array(p0.length / 3).fill(-1)
    const matched = new Uint8Array(ix.length / 3)
    let count = 0
    function id(i: number) {
      if (mapped[i] === -1)
        mapped[i] = points.id(p0[3 * i], p0[3 * i + 1], Math.fround(p0[3 * i + 2] + dz), false)
      return mapped[i]
    }
    for (let i = 0; i < f0.length; i += 3) {
      const a = f0[i], b = f0[i + 1], c = f0[i + 2]
      const z0 = p0[3 * a + 2], z1 = p0[3 * b + 2], z2 = p0[3 * c + 2]
      if (Math.min(z0, z1, z2) <= low || Math.max(z0, z1, z2) >= high) continue
      const h = edge(id(a), id(b)), face = Math.floor(h / 3)
      if (h < 0 || matched[face] || ix[next(next(h))] !== id(c))
        throw Error('A retained triangle away from the cut was rewritten. No edit committed.')
      matched[face] = 1
      count++
    }
    return count
  }
  // The only allowed change beyond the operands' overlap is an
  // internal diagonal swap. Restore the exact source patch, then the
  // caller revalidates topology, embeddedness, volume and serialization.
  function restore(inputs:Mesh[]){
    const boxes=inputs.map(bounds)
    const matched=new Uint8Array(ix.length/3)
    const missing:number[][]=[]
    for(const [k,src] of inputs.entries()){
      const q=src.positions,t=src.indices
      const ids=new Int32Array(q.length/3).fill(-1)
      function id(i:number){
        if(ids[i]<0)ids[i]=points.id(q[3*i],q[3*i+1],q[3*i+2],false)
        return ids[i]
      }
      for(let i=0;i<t.length;i+=3){
        const isolated=boxes.every(({low,high},l)=>k===l||low.some((v,d)=>{
          const x=q[3*t[i]+d],y=q[3*t[i+1]+d],z=q[3*t[i+2]+d]
          return Math.max(x,y,z)<v || Math.min(x,y,z)>high[d]
        }))
        if(!isolated)continue
        const a=id(t[i]),b=id(t[i+1]),c=id(t[i+2]),h=edge(a,b)
        if(h>=0&&ix[next(next(h))]===c)matched[Math.floor(h/3)]=1
        else missing.push([a,b,c])
        if(missing.length>2048)throw Error('Too many rewritten source faces.')
      }
    }
    if(!missing.length)return 0
    const vertices=new Set(missing.flat()),extra:number[]=[]
    for(let i=0;i<ix.length;i+=3)
      if(!matched[i/3]&&vertices.has(ix[i])&&vertices.has(ix[i+1])&&vertices.has(ix[i+2]))extra.push(i)
    if(extra.length!==missing.length)throw Error('Kernel changed detail outside the seam.')
    extra.forEach((h,i)=>ix.set(missing[i],h))
    return missing.length
  }
  return { volume, compare, retained, restore }
}

// Placement describes contact between triangle surfaces, never solid fusion.
// Each surface must still be closed, consistently wound and vertex-manifold;
// unlike audit(), this allows distinct closed shells in one artwork file.
export function auditPlacementSurfaces({positions,indices}:Mesh){
  const vertexCount=positions.length/3
  for(let i=0;i<indices.length;i+=3){
    const a=3*indices[i],b=3*indices[i+1],c=3*indices[i+2]
    const x=positions[b]-positions[a],y=positions[b+1]-positions[a+1],z=positions[b+2]-positions[a+2]
    const u=positions[c]-positions[a],v=positions[c+1]-positions[a+1],w=positions[c+2]-positions[a+2]
    const area=Math.hypot(y*w-z*v,z*u-x*w,x*v-y*u)
    if(!(area>0)||!Number.isFinite(area))throw Error('Zero-area or invalid placement facet.')
  }
  const {twin}=pairEdges(indices,vertexCount)
  const seen=new Uint8Array(indices.length),vertices=new Uint8Array(vertexCount)
  for(let h=0;h<indices.length;h++){
    if(seen[h])continue
    if(vertices[indices[h]])throw Error('Non-manifold placement vertex.')
    vertices[indices[h]]=1
    let k=h
    do{
      seen[k]=1
      k=next(twin[k])
    }while(k!==h)
  }
}
