// Isolated qualification harness: calls production code without changing its guards.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,mkdirSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import Module from 'manifold-3d'
import {unzipSync} from 'fflate'
import {importProp} from '../src/geometry/importProp'
import {binaryStl,verifyStl} from '../src/geometry/binaryStl'
import {buildTile,importedMeshes} from '../src/geometry/buildTile'
import {hybridZip} from '../src/geometry/hybrid'
import {initialTile,LIBRARY,type Tile,type Zone} from '../src/geometry/profile'
import {anchors,valid,referenceSpot} from '../src/editor/placement'
import {serializeProject,type ProjectAsset} from '../src/editor/projectFile'
import {restoreProject} from '../src/workers/restoreProject'
const api=await Module();api.setup()
const mode=process.argv[2], out='qualification/'+mode
mkdirSync(out,{recursive:true})
const arr=(b:Uint8Array)=>Uint8Array.from(b).buffer
const hash=(b:Uint8Array)=>createHash('sha256').update(b).digest('hex')
const base:Tile={...structuredClone(initialTile),props:[],boards:false,step:false,sockets:true,wear:0}
type Stage={status:'pass'|'fail'|'blocked',detail?:unknown}
function stage(f:()=>unknown):Stage {try{return {status:'pass',detail:f()}}catch(e){return {status:'fail',detail:String(e)}}}
const blocked:Stage={status:'blocked',detail:'Prerequisite failed'}
const save=(name:string,b:ArrayBuffer)=>{writeFileSync(join(out,name),new Uint8Array(b));return {triangles:verifyStl(b),sha256:hash(new Uint8Array(b))}}
if(mode==='scenic'||mode==='corrections'){
 const expected=mode==='corrections'?2:20
 const root=mode==='corrections'?'examples/siege-lines-corrections/generated':'src/assets/siege-lines', catalog=JSON.parse(readFileSync(join(root,'catalog.json'),'utf8'))
 assert.equal(catalog.length,expected);assert.equal(new Set(catalog.map((c:any)=>c.id)).size,expected)
 const records:any[]=[]
 for(const c of catalog){
  const rec:any={id:c.id,nozzle:c.nozzle,stockMm:c.mm,zones:c.zones,import:blocked,placement:blocked,persistence:blocked,fused:blocked,hybrid:blocked,standalone:blocked}
  records.push(rec)
  try{
   const raw=readFileSync(join(root,c.file));assert.equal(hash(raw),c.sha256)
   rec.sourceHash=c.sha256;rec.standalone=stage(()=>({triangles:verifyStl(arr(raw))}))
   let a:ProjectAsset
   try{
    a=await importProp(api,arr(raw),{name:c.file,zone:c.zones[0] as Zone,sizeMm:c.mm,face:'-Z'})
    rec.import={status:'pass',detail:{definition:a.def,triangles:a.item.indices.length/3}}
   }catch(e){rec.import={status:'fail',detail:String(e)};continue}
   try{
    const tile:Tile={...base,nozzle:c.nozzle===0.2?'0.2mm':'0.4mm',props:[]}
    const candidates=[...anchors(tile,a.kind,0),...(a.def.allowRotate90?anchors(tile,a.kind,1):[])]
    candidates.sort((p,q)=>Math.abs(p.x)+Math.abs(p.y)-Math.abs(q.x)-Math.abs(q.y))
    const anchor=candidates[0]
    rec.placement=stage(()=>{
     assert.ok(anchor,'No legal stock-scale anchor on primary zone')
     assert.ok(valid(tile,a.kind,anchor));assert.ok(!valid(tile,a.kind,{...anchor,x:1000}))
     tile.props=[{...anchor,id:'qualification-part',kind:a.kind}]
     assert.ok(!valid(tile,a.kind,anchor),'overlap must be rejected')
     assert.ok(valid(tile,a.kind,anchor,'qualification-part'))
     return {anchor,legalAnchors:candidates.length,rotatedAnchors:candidates.filter(p=>p.q%2===1).length,miniatureReference:referenceSpot(tile)}
    })
    if(rec.placement.status!=='pass')continue
    rec.persistence=stage(()=>{
     const serialized=serializeProject({tile,assets:[a]})
     delete LIBRARY[a.kind];importedMeshes.delete(a.kind)
     const restored=restoreProject(api,serialized)
     assert.deepEqual(restored.tile,tile);assert.deepEqual(restored.assets,[a])
     writeFileSync(join(out,c.id+'.project.json'),serialized)
     return {bytes:Buffer.byteLength(serialized),meshTriangles:restored.mesh.indices.length/3}
    })
    // If restore fails, independently test the original placement with its original registry.
    LIBRARY[a.kind]=a.def;importedMeshes.set(a.kind,a.item)
    rec.fused=stage(()=>save(c.id+'-fused.stl',binaryStl(buildTile(api,tile))))
    rec.hybrid=stage(()=>{
     const zip=hybridZip(api,tile,c.id), parts=unzipSync(new Uint8Array(zip))
     assert.deepEqual(Object.keys(parts).sort(),[c.id+'_base_04mm.stl',c.id+'_props_02mm.stl'])
     const detail=Object.fromEntries(Object.entries(parts).map(([name,bytes])=>[name,{triangles:verifyStl(arr(bytes)),sha256:hash(bytes)}]))
     writeFileSync(join(out,c.id+'-hybrid.zip'),new Uint8Array(zip));return detail
    })
   }finally{delete LIBRARY[a.kind];importedMeshes.delete(a.kind)}
  }catch(e){rec.error=String(e)}
  finally{writeFileSync(join(out,'results.json'),JSON.stringify(records,null,2));console.log(JSON.stringify(rec))}
 }
 assert.equal(records.length,expected)
 const stages=['import','placement','persistence','fused','hybrid','standalone']
 const summary=Object.fromEntries(stages.map(s=>[s,Object.fromEntries(['pass','fail','blocked'].map(k=>[k,records.filter(r=>r[s].status===k).length]))]))
 writeFileSync(join(out,'summary.json'),JSON.stringify(summary,null,2));console.log(summary)
 // Report all expected guard rejections first, then fail promotion gate.
 if(records.some(r=>stages.some(s=>r[s].status!=='pass')))process.exitCode=1
}else if(mode==='tiles'){
 const root='examples/siege-lines-tiles/stl', files=readdirSync(root).filter(n=>n.endsWith('.stl')).sort()
 assert.equal(files.length,4)
 const rows=files.map(file=>{const b=readFileSync(join(root,file));return {file,sha256:hash(b),productionValidator:stage(()=>({triangles:verifyStl(arr(b))}))}})
 writeFileSync(join(out,'results.json'),JSON.stringify(rows,null,2));console.log(rows)
 save('reference-straight.stl',binaryStl(buildTile(api,base)))
 save('reference-corner-90.stl',binaryStl(buildTile(api,{...base,shape:'90° Corner',turn:1})))
 if(rows.some(r=>r.productionValidator.status!=='pass'))process.exitCode=1
}else throw Error('Choose scenic, corrections or tiles')
