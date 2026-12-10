import Module from 'manifold-3d'
import wasmUrl from 'manifold-3d/manifold.wasm?url'
import {buildTile,libraryMesh,type MeshData} from '../geometry/buildTile'
import {publishRestore,serialWorkerQueue,type WorkerState} from './restoreProject'
import {binaryStl} from '../geometry/binaryStl'
import {hybridZip} from '../geometry/hybrid'
import {importProp} from '../geometry/importProp'
import {LIBRARY,type Kind} from '../geometry/profile'
import type {Reply,Request} from './protocol'
const ready=Module({locateFile:()=>wasmUrl}).then(api=>{api.setup();return api})
const send=(message:Reply,transfer:Transferable[]=[])=>self.postMessage(message,{transfer})
const state:WorkerState={maxRevision:-1,restoredRevision:-1}
async function handle(m:Request){
 try{
  const api=await ready
  if(m.action==='restore'){
    // No transfer: cached and registered buffers must survive publication.
    publishRestore(api,state,m,reply=>{send(reply)});return
  }
  if('revision'in m){
    if(m.revision<state.restoredRevision)throw Error('Request predates the restored project.')
    state.maxRevision=Math.max(state.maxRevision,m.revision)
  }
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
  const mesh=state.last?.revision===m.revision?state.last.mesh:buildTile(api,m.tile,'fused',draft)
  if(!draft)state.last={revision:m.revision,mesh}
  if(m.action==='build'){
    const copy={...mesh,positions:mesh.positions.slice(),indices:mesh.indices.slice()}
    send({action:'build',revision:m.revision,mesh:copy,draft},[copy.positions.buffer,copy.indices.buffer])
  }else{
    const bytes=binaryStl(mesh)
    send({action:'export',revision:m.revision,bytes,name:slug+'.stl',hybrid:false},[bytes])
  }
 }catch(err){
   const message=err instanceof Error?err.message:String(err)
   if(m.action==='restore')send({action:'error',source:'restore',revision:m.revision,requestId:m.requestId,message})
   else send({action:'error',source:m.action,revision:'revision'in m?m.revision:-1,message})
 }
}
// Imports await mesh loaders; preserve FIFO so an earlier import cannot finish
// after a replacement and leak its asset back into the new project.
const enqueue=serialWorkerQueue(handle)
self.onmessage=(e:MessageEvent<Request>)=>{void enqueue(e.data)}
