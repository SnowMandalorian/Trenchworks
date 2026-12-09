import Module from 'manifold-3d'
import wasmUrl from 'manifold-3d/manifold.wasm?url'
import {buildTile,libraryMesh,type MeshData} from '../geometry/buildTile'
import {binaryStl} from '../geometry/binaryStl'
import {hybridZip} from '../geometry/hybrid'
import {importProp} from '../geometry/importProp'
import {LIBRARY,type Kind} from '../geometry/profile'
import type {Reply,Request} from './protocol'
const ready=Module({locateFile:()=>wasmUrl}).then(api=>{api.setup();return api})
const send=(message:Reply,transfer:Transferable[]=[])=>self.postMessage(message,{transfer})
let last:{revision:number;mesh:MeshData}|undefined
self.onmessage=async(e:MessageEvent<Request>)=>{
 const m=e.data
 try{
  const api=await ready
  if(m.action==='import'){
    const result=await importProp(api,m.data,m.settings)
    send({action:'import',...result});return
  }
  if(m.action==='library'){
    const items=Object.fromEntries((Object.keys(LIBRARY)as Kind[]).map(k=>[k,libraryMesh(api,k)])) as Record<Kind,MeshData>
    send({action:'library',items});return
  }
  const slug='Trenchworks-'+m.tile.shape.replace('°','').replace('’','').replaceAll(' ','-')+'-'+m.tile.size+'mm'
  if(m.action==='export'&&m.hybrid){
    const bytes=hybridZip(api,m.tile,slug)
    send({action:'export',revision:m.revision,bytes,name:slug+'_hybrid.zip',hybrid:true},[bytes]);return
  }
  const draft=m.action==='build'&&m.draft
  const mesh=last?.revision===m.revision?last.mesh:buildTile(api,m.tile,'fused',draft)
  if(!draft)last={revision:m.revision,mesh}
  if(m.action==='build'){
    const copy={...mesh,positions:mesh.positions.slice(),indices:mesh.indices.slice()}
    send({action:'build',revision:m.revision,mesh:copy,draft},[copy.positions.buffer,copy.indices.buffer])
  }else{
    const bytes=binaryStl(mesh)
    send({action:'export',revision:m.revision,bytes,name:slug+'.stl',hybrid:false},[bytes])
  }
 }catch(err){send({action:'error',source:m.action,revision:'revision'in m?m.revision:-1,message:err instanceof Error?err.message:String(err)})}
}
