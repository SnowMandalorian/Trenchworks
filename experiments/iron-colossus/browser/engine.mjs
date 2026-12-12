// Binary STL → indexed master or a one-pass affine export. No preview is an input.
import { sha256 } from '@noble/hashes/sha256'
import { bytesToHex } from '@noble/hashes/utils'

const BLOCK = 16384 // Same slice size as Foundry's dense scanner.
const isBoolean = ({op}) => op==='union' || op==='subtract' || op==='intersect'
const finite = Number.isFinite
const digest = /^[0-9a-f]{64}$/
const vector = (v, n) => Array.isArray(v) && v.length === n && v.every(finite)

function determinant(m) {
  return m[0]*(m[5]*m[10]-m[6]*m[9])-m[1]*(m[4]*m[10]-m[6]*m[8])+m[2]*(m[4]*m[9]-m[5]*m[8])
}

export function validate(recipe) {
  if (recipe?.version !== 1 || !Array.isArray(recipe.operations) || !recipe.operations.length ||
      (recipe.sourceSha256 !== undefined && !digest.test(recipe.sourceSha256)))
    throw Error('Expected version 1, optional lowercase sourceSha256, and nonempty operations.')
  if(Object.keys(recipe).some(k=>!['version','sourceSha256','operations'].includes(k)))
    throw Error('Unexpected recipe field.')
  for (const o of recipe.operations) {
    const keys={index:[],transform:['matrix'],cut:['point','normal'],crop:['min','max'],
      component:['index'],union:['toolSha256'],subtract:['toolSha256'],intersect:['toolSha256']}
    if(!Object.hasOwn(keys,o?.op) || Object.keys(o).some(k=>k!=='op'&&!keys[o.op].includes(k)))
      throw Error('Unknown operation or field.')
    if (o?.op === 'index') {
      if (recipe.operations.length!==1) throw Error('Index inspection cannot be combined with edits.')
    } else if (o?.op === 'transform') {
      const m = o.matrix
      if (!vector(m,16) || m[12] || m[13] || m[14] || m[15] !== 1 || !finite(determinant(m)) || !determinant(m))
        throw Error('Expected nonsingular 4×4 row-major affine matrix.')
    } else if (o?.op === 'cut') {
      if (!vector(o.normal,3) || !vector(o.point,3) || !(Math.hypot(...o.normal)>0) ||
          !finite(Math.hypot(...o.normal))) throw Error('Invalid cut plane.')
    } else if (o?.op === 'crop') {
      if (!vector(o.min,3) || !vector(o.max,3) || o.max.some((v,i)=>v<=o.min[i] || !finite(v-o.min[i])))
        throw Error('Invalid crop box.')
    } else if (o?.op === 'component') {
      if (!Number.isSafeInteger(o.index) || o.index<0) throw Error('Invalid component index.')
    } else if (isBoolean(o)) {
      if (!digest.test(o.toolSha256)) throw Error('Boolean requires toolSha256.')
    } else throw Error('Unsupported operation.')
  }
}

async function header(file) {
  if (!file || file.size < 84) throw Error('Missing or truncated binary STL.')
  const bytes = new Uint8Array(await file.slice(0,84).arrayBuffer())
  const count = new DataView(bytes.buffer).getUint32(80,true)
  if (!count || file.size !== count * 50 + 84) throw Error('Invalid binary STL length.')
  return { bytes, count }
}

// Maintain one exact Float32 tuple per unique position; no rounded grid key. Use an
// independent mix for each word. +0 and -0 intentionally share a key.
class Index {
  constructor(n, budget) {
    // STL contains at most 3n distinct corners. Reserve in advance so hostile unwelded
    // input cannot invalidate an estimate, but normal closed meshes touch far less.
    this.width = 2 ** Math.ceil(Math.log2(4*n))
    this.bytes = this.width*4 + 48*n
    if (this.bytes > budget || this.width > 2**31) throw Error('Index buffer budget exceeded: ' + this.bytes + ' bytes requested.')
    this.table = new Uint32Array(this.width)
    this.points = new Float32Array(n*9)
    this.faces = new Uint32Array(n*3)
    this.size = 0
    this.tmp = new Float32Array(3)
    this.bits = new Int32Array(this.tmp.buffer)
  }
  insert(x,y,z) {
    const p=this.points, tmp=this.tmp, b=this.bits, mask=this.width-1
    tmp[0]=x||0; tmp[1]=y||0; tmp[2]=z||0
    let h = Math.imul(b[0],73856093) ^ Math.imul(b[1],19349663) ^ Math.imul(b[2],83492791)
    h = Math.imul(h ^ (h>>>16), 0x7feb352d)
    h = Math.imul(h ^ (h>>>15), 0x846ca68b)
    let j=(h ^ (h>>>16)) & mask
    while(this.table[j]) {
      const i=this.table[j]-1, k=i*3
      if (p[k]===x && p[k+1]===y && p[k+2]===z) return i
      j=(j+1)&mask
    }
    const i=this.size++
    this.table[j]=i+1
    p.set(tmp,i*3)
    return i
  }
}

function bounds() { return {min:[Infinity,Infinity,Infinity],max:[-Infinity,-Infinity,-Infinity]} }
function measure(b,p) {
  for(let i=0;i<9;i++) {
    const k=i%3
    b.min[k]=Math.min(b.min[k],p[i]); b.max[k]=Math.max(b.max[k],p[i])
  }
}
function writeFace(v,offset,p,b) {
  const x=p[3]-p[0],y=p[4]-p[1],z=p[5]-p[2],u=p[6]-p[0],w=p[7]-p[1],t=p[8]-p[2]
  const a=y*t-z*w,d=z*u-x*t,c=x*w-y*u, length=Math.hypot(a,d,c)
  if (!finite(length) || !length) throw Error('Non-finite or zero-area output triangle; no file committed.')
  v.setFloat32(offset,a/length,true); v.setFloat32(offset+4,d/length,true); v.setFloat32(offset+8,c/length,true)
  for(let j=0;j<9;j++) v.setFloat32(offset+12+4*j,p[j],true)
  measure(b,p)
}

function output(count,emit) {
  const bytes=new Uint8Array(84)
  bytes.set(new TextEncoder().encode('Iron Colossus | candidate only | mm | Z up'))
  new DataView(bytes.buffer).setUint32(80,count,true)
  const hash=sha256.create(), b=bounds()
  async function send(chunk) {
    hash.update(chunk)
    await emit(chunk.buffer)
  }
  return {b, begin:()=>send(bytes),send,
    finish:()=>({sha256:bytesToHex(hash.digest()),facets:count,bytes:84+50*count,bounds:b})}
}

async function intake(file,expected,index,stream,progress) {
  const {bytes,count}=await header(file)
  const hash=sha256.create().update(bytes), b=bounds(),p=new Float32Array(9)
  const matrix=stream?.matrix, reverse=matrix && determinant(matrix)<0
  if(stream) await stream.out.begin()
  for(let first=0;first<count;first+=BLOCK) {
    const size=Math.min(BLOCK,count-first)*50,start=84+first*50
    const block=await file.slice(start,start+size).arrayBuffer()
    if(block.byteLength!==size) throw Error('Short STL read.')
    const data=new DataView(block)
    hash.update(new Uint8Array(block))
    const out=stream ? new DataView(new ArrayBuffer(size)) : null
    for(let offset=0;offset<size;offset+=50) {
      for(let k=0;k<3;k++) if(!finite(data.getFloat32(offset+4*k,true))) throw Error('Non-finite normal.')
      for(let j=0;j<9;j++) {
        p[j]=data.getFloat32(offset+12+4*j,true)
        if(!finite(p[j])) throw Error('Non-finite coordinate.')
      }
      measure(b,p)
      for(let j=0;j<9;j+=3) {
        const x=p[j],y=p[j+1],z=p[j+2]
        if(index) index.faces[3*(first+offset/50)+j/3]=index.insert(x,y,z)
        else for(let k=0;k<3;k++) p[j+k]=matrix[4*k]*x+matrix[4*k+1]*y+matrix[4*k+2]*z+matrix[4*k+3]
      }
      if(out) {
        if(reverse) for(let k=3;k<6;k++) { const a=p[k];p[k]=p[k+3];p[k+3]=a }
        writeFace(out,offset,p,stream.out.b)
      }
    }
    if(out) await stream.out.send(new Uint8Array(out.buffer))
    progress(first+size/50,count)
  }
  const sha=bytesToHex(hash.digest())
  if(expected!==undefined && expected!==sha) throw Error('Source hash mismatch. Staged output discarded.')
  return {sha256:sha,facets:count,bytes:file.size,bounds:b,vertices:index?.size,indexBytes:index?.bytes}
}

export async function execute({source,recipe,tool,indexBudget=512*1024**2}, getApi, emit, progress) {
  validate(recipe)
  if(!Number.isSafeInteger(indexBudget)||indexBudget<=0) throw Error('Invalid index budget.')
  const start=performance.now(), stages={}
  let previous=start
  const mark=key=>{const t=performance.now();stages[key]=t-previous;previous=t}
  const {count}=await header(source)
  const single=recipe.operations.length===1 && recipe.operations[0].op==='transform'
  let input,second,result,mode
  if(recipe.operations[0].op==='index') {
    const index=new Index(count,indexBudget)
    input=await intake(source,recipe.sourceSha256,index,null,progress)
    mark('indexWithoutKernelMs')
    return {version:1,mode:'index-only',units:'mm',up:'Z',qualification:'inspection-only',
      input,recipe:{...recipe,sourceSha256:input.sha256},stages,elapsedMs:performance.now()-start}
  } else if(single) {
    mode='streamed-affine'
    const out=output(count,emit)
    input=await intake(source,recipe.sourceSha256,null,{out,matrix:recipe.operations[0].matrix},progress)
    result=out.finish()
    mark('streamMs')
  } else {
    mode='indexed-manifold'
    // The 1.058M repeated-floor cut sampled ~589 worker bytes/facet. Include
    // 35% headroom for admission, not an assertion of peak memory or RSS.
    const hasTool=recipe.operations.some(isBoolean)
    const combined=count+(hasTool?(await header(tool)).count:0)
    if(combined*800>1024**3) throw Error('Estimated solid workspace exceeds 1 GiB. Try indexing only or an offline backend.')
    const api=await getApi(), handles=[]
    const keep=s=>{handles.push(s);return s}
    function check(s) {
      const status=s.status()
      if(status!=='NoError' || s.isEmpty() || !finite(s.volume()) || s.volume()<=0)
        throw Error('Kernel rejected empty, invalid or nonpositive mesh: '+status)
      return s
    }
    let remaining=indexBudget
    async function load(file,expected) {
      const index=new Index((await header(file)).count,remaining)
      remaining-=index.bytes
      const meta=await intake(file,expected,index,null,progress)
      const mesh=new api.Mesh({numProp:3,vertProperties:index.points.subarray(0,index.size*3),triVerts:index.faces})
      const solid=check(keep(new api.Manifold(mesh)))
      if (solid.numTri()!==meta.facets) throw Error('Kernel changed input facet count: '+meta.facets+' to '+solid.numTri()+'. No working copy committed.')
      return {meta,solid}
    }
    mark('initMs')
    try {
      let {meta,solid}=await load(source,recipe.sourceSha256)
      input=meta
      let other
      for(const o of recipe.operations) if(isBoolean(o)) {
        if(!other) {const loaded=await load(tool,o.toolSha256);second=loaded.meta;other=loaded.solid}
        else if(second.sha256!==o.toolSha256) throw Error('Select one common tool for this job.')
      }
      mark('indexAndImportMs')
      const components=[]
      for(const o of recipe.operations) {
        if(o.op==='transform') {
          const m=o.matrix
          solid=keep(solid.transform(m.map((_,i)=>m[(i%4)*4+Math.floor(i/4)])))
        } else if(o.op==='cut') {
          const n=o.normal.map(x=>x/Math.hypot(...o.normal))
          const offset=n.reduce((sum,v,i)=>sum+v*o.point[i],0)
          if(!finite(offset)) throw Error('Invalid plane offset.')
          solid=keep(solid.trimByPlane(n,offset))
        } else if(o.op==='crop') {
          const box=keep(keep(api.Manifold.cube(o.max.map((hi,i)=>hi-o.min[i]))).translate(o.min))
          solid=keep(solid.intersect(box))
        } else if(o.op==='component') {
          const all=solid.decompose().map(keep).sort((a,b)=>{
            const delta=b.volume()-a.volume()
            if(delta) return delta
            const x=a.boundingBox(),y=b.boundingBox()
            for(const key of ['min','max']) for(let i=0;i<3;i++) {
              if(x[key][i]!==y[key][i]) return x[key][i]-y[key][i]
            }
            return 0
          })
          components.push(all.map(c=>c.numTri()))
          if(!all[o.index]) throw Error('No such component.')
          solid=all[o.index]
        } else if(o.op==='union') solid=keep(solid.add(other))
        else if(o.op==='subtract') solid=keep(solid.subtract(other))
        else if(o.op==='intersect') solid=keep(solid.intersect(other))
        check(solid)
      }
      mark('operationMs')
      const {triVerts:f,vertProperties:v,numProp}=solid.getMesh(), p=new Float32Array(9)
      const out=output(f.length/3,emit)
      await out.begin()
      for(let first=0;first<f.length;first+=BLOCK*3) {
        const end=Math.min(f.length,first+BLOCK*3)
        const data=new DataView(new ArrayBuffer((end-first)/3*50))
        for(let i=first;i<end;i+=3) {
          for(let j=0;j<9;j++) p[j]=v[numProp*f[i+Math.floor(j/3)]+j%3]
          writeFace(data,(i-first)/3*50,p,out.b)
        }
        await out.send(new Uint8Array(data.buffer))
      }
      result={...out.finish(),kernelStatus:solid.status(),volumeMm3:solid.volume(),componentFaceCounts:components}
      mark('serializeMs')
    } finally {
      for(const h of handles.reverse()) h.delete()
    }
  }
  return {version:1,mode,units:'mm',up:'Z',qualification:'unqualified-working-copy',input,tool:second,
    recipe:{...recipe,sourceSha256:input.sha256},result,stages,elapsedMs:performance.now()-start}
}
