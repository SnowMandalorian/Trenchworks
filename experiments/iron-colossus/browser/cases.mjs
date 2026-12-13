// Generate private benchmark manifests using local model paths, never upload them.
import { resolve } from 'node:path'
import { readFile, writeFile, mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { createHash } from 'node:crypto'
import Module from 'manifold-3d'
const [mode,...args]=process.argv.slice(2)
const files=mode==='replay'?args.slice(0,1):args
if(!['index','edit','floor','intersection','affine','replay'].includes(mode)||!files.length)
  throw Error('Usage: cases.mjs index|affine|edit|floor|intersection|replay <binary STL paths...>')
const jobs=[]
for(const name of files) {
  const file=resolve(name)
  const src=await readFile(file)
  if(src.length<84||84+50*src.readUInt32LE(80)!==src.length) throw Error('Invalid STL')
  const hash=b=>createHash('sha256').update(b).digest('hex')
  const submittedHash=hash(src)
  const add=(op,extra={})=>jobs.push({file,submittedHash,operations:[op],...extra})
  if(mode==='replay') {
    if(!args[1]||args.length>3)throw Error('Usage: cases.mjs replay source.stl recipe.json [cutter.stl]')
    const recipe=JSON.parse(await readFile(args[1],'utf8'))
    const {validate}=await import('./engine.mjs')
    validate(recipe)
    if(recipe.sourceSha256!==submittedHash)throw Error('Source digest missing or mismatched.')
    const operations=recipe.operations
    const tools=operations.filter(o=>o.toolSha256)
    if(!!args[2]!==!!tools.length)throw Error('Provide a cutter only for Boolean operations.')
    const cutter=args[2]?resolve(args[2]):undefined
    if(cutter) {
      const toolHash=hash(await readFile(cutter))
      if(tools.some(o=>o.toolSha256!==toolHash))throw Error('Tool digest mismatch.')
    }
    jobs.push({file,submittedHash,operations,cutter})
    continue
  }
  if(mode==='index') {add({op:'index'});continue}
  if(mode==='floor'||mode==='intersection') {
    if(submittedHash!=='77099d0aa6571206ba9681894eb67ece6c2d18a7ae7b2e0e7922747025041390')
      throw Error('Use OpenForge circle_floor_1.stl for the common box benchmark.')
    const api=await Module();api.setup()
    const box=api.Manifold.cube([8,9,5])
    const solid=box.translate([46,45,-3])
    const {triVerts,vertProperties}=solid.getMesh()
    const b=Buffer.alloc(84+50*triVerts.length/3)
    b.writeUInt32LE(triVerts.length/3,80)
    for(let i=0;i<triVerts.length;i++)
      for(let k=0;k<3;k++)b.writeFloatLE(vertProperties[triVerts[i]*3+k],96+50*Math.floor(i/3)+12*(i%3)+4*k)
    solid.delete();box.delete()
    const cutter=resolve(await mkdtemp(resolve(tmpdir(),'col-bench-')),'common-box.stl')
    await writeFile(cutter,b)
    if(mode==='intersection') {
      // The negative control has an internally consistent STL length but one
      // face missing. Never mutate even the buffer that holds the real file.
      const broken=Buffer.from(src.subarray(0,-50))
      broken.writeUInt32LE(src.readUInt32LE(80)-1,80)
      const openFile=resolve(await mkdtemp(resolve(tmpdir(),'col-open-')),'floor-open.stl')
      await writeFile(openFile,broken,{flag:'wx'})
      const op={op:'intersect',toolSha256:hash(b)}
      add(op,{cutter,file:openFile,submittedHash:hash(broken),expectNonManifold:true})
      add(op,{cutter})
      continue
    }
    for(const op of ['union','subtract']) add({op,toolSha256:hash(b)},{cutter})
    continue
  }
  add({op:'transform',matrix:[1,0,0,10,0,-1,0,0,0,0,1,0,0,0,0,1]})
  if(mode==='affine')continue
  const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity]
  for(let i=96;i<src.length;i+=50)for(let j=0;j<9;j++) {
    const x=src.readFloatLE(i+j*4),k=j%3
    min[k]=Math.min(min[k],x); max[k]=Math.max(max[k],x)
  }
  const mid=min.map((v,i)=>(v+max[i])/2)
  add({op:'cut',normal:[0,0,1],point:mid})
  add({op:'crop',min,max:[mid[0],max[1],max[2]]})
  add({op:'component',index:0})
}
console.log(JSON.stringify(jobs,null,2))
