import {makeWrapPreview,type WrapPart,type WrapRole} from './advancedResin3d'
import './advancedResinPanel.css'

type Plan={
 v:1;sourceSHA256:string;miniature:string[];supports:string[];protected:string[];
 selected:string[];zoneZ:[number,number];targetDiameterMm:number
}
type Review={sourceSHA256:string;token:string;parts:WrapPart[];proposal:Plan}
type Result={miniature:Uint8Array;supports:Uint8Array;summary:{count:number;min:number;max:number}}
type Selection={key:string;hash:string;name:string;scaled?:boolean}
type OfficialPart=WrapPart&{partIndex:number;name:string;role:'miniature'|'supports';locked?:boolean}
type InspectOfficialResult={sourceSHA256:string;partCount:number;totalFaces:number;miniatureParts:number;supportParts:number;parts:OfficialPart[]}
type ConvertResult={miniature:Uint8Array;supports:Uint8Array;summary:{miniatureFaces:number;supportsFaces:number;tipsFaces:number;partCount:number;addon:string}}
type Bridge={
 available():Promise<boolean>;choose():Promise<boolean>;inspect(a:Uint8Array,b:string):Promise<Review>;
 reinforce(token:string,plan:Plan):Promise<Result>;cancel():Promise<boolean>;
 inspectOfficial?:(source:Uint8Array,hash:string,opts?:Record<string,unknown>)=>Promise<InspectOfficialResult>;
 convert?:(source:Uint8Array,hash:string,opts?:Record<string,unknown>)=>Promise<ConvertResult>;
 save?:(bytes:Uint8Array,suggestedName:string)=>Promise<{saved:boolean;filePath?:string}>;
 onStage?:(cb:(msg:string)=>void)=>()=>void;
}
type Props={current:()=>Selection|undefined;available:()=>boolean;read:(hash:string)=>Promise<Blob|undefined>;
 download:(blob:Blob,name:string)=>void}
type Draft={keep:Set<string>;target:number;flagged:boolean}

function resultPart(id:string,bytes:Uint8Array):WrapPart{
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
 const faces=view.getUint32(80,true)
 if(!faces||faces>1_000_000||bytes.length!==84+50*faces)throw Error('The checked output is incomplete.')
 const preview=new Float32Array(faces*9)
 const bounds:WrapPart['bounds']=[[Infinity,Infinity,Infinity],[-Infinity,-Infinity,-Infinity]]
 for(let i=0;i<faces;i++)for(let j=0;j<9;j++){
   const v=view.getFloat32(96+i*50+j*4,true)
   if(!Number.isFinite(v))throw Error('The checked output contains an invalid coordinate.')
   preview[i*9+j]=v
   bounds[0][j%3]=Math.min(bounds[0][j%3],v)
   bounds[1][j%3]=Math.max(bounds[1][j%3],v)
 }
 return {id,faces,preview,bounds}
}

// A fresh worker and source/revision binding per request. Cancellation ends
// packaging immediately, even when a high-resolution archive is compressing.
function pack(result:Result,name:string,key:string,pair:boolean,signal:AbortSignal):Promise<Blob>{
 return new Promise((resolve,reject)=>{
   signal.throwIfAborted()
   const worker=new Worker(new URL('./advancedResinExport.worker.ts',import.meta.url),{type:'module'})
   const finish=(file?:Blob,error?:string)=>{
     clearTimeout(timer);signal.removeEventListener('abort',cancel);worker.terminate()
     if(file instanceof Blob&&file.size>0)resolve(file)
     else reject(Error(error||'The checked project could not be packaged.'))
   }
   const cancel=()=>finish(undefined,'Cancelled.')
   const timer=setTimeout(()=>finish(undefined,'Packaging took too long. Nothing was saved.'),120_000)
   signal.addEventListener('abort',cancel,{once:true})
   worker.onerror=worker.onmessageerror=()=>finish()
   worker.onmessage=e=>e.data?.key===key?finish(e.data.file,e.data.error):finish()
   try{worker.postMessage({miniature:result.miniature,supports:result.supports,name,key,pair})}
   catch{finish()}
 })
}

// No production caller passes this capability. A fixture must explicitly supply
// a private bridge as well as a proof callback; never pair it with native IPC.
type GeneratedFixture = Readonly<{
 bridge:Bridge
 prove:(input:{bytes:number[];roles:{id:string;role:'miniature'|'support'}[];selection:string|undefined})=>Promise<string>
}>
export function mountAdvancedResin(p:Props,fixture?:GeneratedFixture){
 const ambient=(window as Window&{ifsAdvancedResin?:Bridge}).ifsAdvancedResin
 const synthetic=import.meta.env.MODE==='toybox-generated-fixture'&&location.protocol==='http:'&&location.hostname==='127.0.0.1'&&fixture&&fixture.bridge!==ambient?fixture:undefined
 const bridge=import.meta.env.MODE==='toybox-generated-fixture'?(synthetic?.bridge??ambient):ambient
 let fixtureConsumed=false
 const d=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById('adv-'+id) as T
 const button=(id:string)=>d<HTMLButtonElement>(id)
 const dialog=d<HTMLDialogElement>('dialog'), target=d<HTMLInputElement>('target'),isolate=d<HTMLInputElement>('isolate')
 let source:Selection|undefined, review:Review|undefined, mesh:ReturnType<typeof makeWrapPreview>|undefined
 let result:{out:Result;project:Blob;parts:WrapPart[]}|undefined
 let enabled=false,verified=false,after=false,focus=false,picked:string|undefined
 let task:AbortController|undefined
 let draft:Draft={keep:new Set(),target:1.3,flagged:false}
 const history:Draft[]=[]
 const roles=new Map<string,WrapRole>()
 let officialBytes:Uint8Array|undefined, officialInfo:InspectOfficialResult|undefined
 const officialMini=new Set<number>()
 const officialPartById=new Map<string,OfficialPart>()
 const ready=()=>!!(source&&dialog.open&&source.key===p.current()?.key&&source.hash===p.current()?.hash&&p.available())
 const valid=(ctl:AbortController)=>task===ctl&&!ctl.signal.aborted&&ready()
 const status=(s:string,err=false)=>{d('status').textContent=s;d('status').dataset.error=String(err)}
 const fileName=()=> (source!.name.replace(/\.stl$/i,'').replace(/[^a-z0-9 _-]/gi,'_').slice(0,60)||'Miniature')+'-A1'
 function release(){
   task?.abort()
   if(enabled)void bridge?.cancel().catch(()=>{})
   mesh?.dispose();mesh=undefined;review=result=picked=undefined;officialBytes=officialInfo=undefined
   officialMini.clear();officialPartById.clear();roles.clear();history.length=0
   d('parts').replaceChildren();focus=isolate.checked=false;d<HTMLDetailsElement>('list').open=false
 }
 function sync(){
   if(source&&dialog.open&&!ready()){
     release();source=undefined
     status('Your selection changed. Reopen the original to start again. Nothing was saved.',true)
   }
   button('open').disabled=!enabled||!p.current()||!p.available()||!!task||dialog.open
   d('help').textContent=enabled?'Select one pre-supported STL. Only a separate copy will be made.':
     'Support conversion is unavailable in this build. No replacement supports will be generated.'
   d('progress').hidden=button('cancel').hidden=!task
   button('cancel').disabled=!!task?.signal.aborted
   const hasPreview=!!(review||officialInfo)
   d('review').hidden=!hasPreview
   d('edit').hidden=!!result
   d('preview').hidden=!result
   for(const id of ['a1','pair','compare','revert'])button(id).disabled=!!task||!result
   if(officialInfo){
     d('advanced').hidden=false
     for(const id of ['focus','undo','reset','wrong'])button(id).hidden=true
     target.hidden=d('mm').hidden=true
     d('count').textContent=officialMini.size+' miniature part'+(officialMini.size===1?'':'s')+' (gold) � '+
       officialInfo.supportParts+' support parts (blue). Tap a part to swap if needed.'
     button('run').disabled=!!task||!!result||officialMini.size<1||officialMini.size>=officialInfo.partCount
     button('run').textContent='Convert & Save 3MF'
     isolate.disabled=!!task||!!result
     return
   }
   d('advanced').hidden=true
   for(const id of ['focus','undo','reset','wrong'])button(id).hidden=false
   target.hidden=d('mm').hidden=false
   button('run').textContent='Confirm & save A1 3MF'
   if(!review)return
   const n=review.proposal.selected.length-draft.keep.size
   button('run').disabled=!!task||!!result||draft.flagged||n<1
   button('undo').disabled=button('reset').disabled=!!task||!history.length
   target.disabled=button('wrong').disabled=button('focus').disabled=isolate.disabled=!!task||!!result
   button('focus').textContent=focus?'Show whole model':'Show only eligible shafts'
   button('focus').setAttribute('aria-pressed',String(focus))
   target.value=String(Math.round(draft.target*10))
   d('mm').textContent=draft.target.toFixed(1)+' mm'
   const total=review.proposal.selected.length
   d('count').textContent=total===1?(n?'One eligible shaft selected.':'The only eligible shaft is protected.'):
     n+' of '+total+' eligible shafts selected.'
   d('view').textContent=after?'Checked copy':'Original'
   button('compare').textContent=after?'Show original':'Show checked copy'
 }
 function paint(reload=false){
   if(!mesh||(!review&&!officialInfo))return
   if(reload)mesh.load(result&&after?result.parts:(officialInfo?officialInfo.parts:review!.parts),true)
   if(result){
     mesh.highlight(after?new Map([['model','sculpt'],['supports','editable']]):roles,new Set())
     d('picked').textContent='The Table and original STL have not changed.'
     return
   }
   if(officialInfo){
     mesh.highlight(roles,new Set(),picked,!!picked&&isolate.checked)
     const op=picked?officialPartById.get(picked):undefined
     d('picked').textContent=op?(op.name+' � '+(roles.get(op.id)==='sculpt'?'Miniature (gold)':'Supports (blue)')+
       (op.locked?' � bulk support cluster':'')):'Tap a part in 3D or the list to verify miniature vs supports.'
     return
   }
   mesh.highlight(roles,draft.keep,picked,!!picked&&isolate.checked,focus?new Set(review!.proposal.selected):undefined)
   const n=review!.parts.findIndex(q=>q.id===picked)
   const desc=n<0?'Tap a shaft or inspect the parts list.':('Part '+(n+1)+' � '+(
     roles.get(picked!)==='sculpt'?'Miniature � locked':draft.keep.has(picked!)?'Protected by you':
     review!.proposal.selected.includes(picked!)?'Shaft � eligible for thickening':'Support or base � locked'))
   d('picked').textContent=desc
 }
 function remember(next:Draft){
   if(task||result||!review)return
   history.push(draft);if(history.length>64)history.shift()
   draft=next;refresh()
 }
 function refresh(){
   status(draft.flagged?'A role is in doubt. This model needs a fresh review, not an automatic change. Nothing was exported.':
     review!.proposal.selected.length===draft.keep.size?'No shafts selected. Tap one to restore it.':
     'Check both colors. If the artwork and supports are mixed, stop before saving.',draft.flagged)
   sync();paint()
 }
 function tap(id:string,toggle=true){
   if(officialInfo&&mesh&&!task&&!result){
     picked=id
     const op=officialPartById.get(id)
     if(toggle&&op&&!op.locked&&op.partIndex>=0){
       if(officialMini.has(op.partIndex)){officialMini.delete(op.partIndex);roles.set(id,'editable')}
       else{officialMini.add(op.partIndex);roles.set(id,'sculpt')}
       sync()
     }
     paint();return
   }
   if(!review||!mesh||task||result)return
   picked=id
   if(toggle&&review.proposal.selected.includes(id)){
     const keep=new Set(draft.keep)
     if(keep.has(id))keep.delete(id);else keep.add(id)
     remember({...draft,keep})
   }else paint()
 }
 function loadOfficial(info:InspectOfficialResult, bytes:Uint8Array){
   officialInfo=info;officialBytes=bytes
   officialMini.clear();officialPartById.clear();roles.clear()
   const rows=document.createDocumentFragment()
   for(const part of info.parts){
     officialPartById.set(part.id,part)
     if(part.role==='miniature'&&part.partIndex>=0){officialMini.add(part.partIndex);roles.set(part.id,'sculpt')}
     else roles.set(part.id,'editable')
     const row=document.createElement('button');row.type='button'
     row.textContent=part.name+' � '+(part.role==='miniature'?'Miniature':'Supports')+' � '+part.faces.toLocaleString()+' faces'
     row.onclick=()=>tap(part.id,!part.locked)
     rows.append(row)
   }
   d('parts').replaceChildren(rows);sync()
   try{
     mesh=makeWrapPreview(d<HTMLCanvasElement>('map'),tap);mesh.load(info.parts)
     status('Check the two-color preview (Gold = Miniature, Blue = Supports), then click Convert & Save 3MF.')
     paint()
   }catch{
     release()
     status('Could not display the 3D preview.',true)
   }
 }
 function load(r:Review){
   review=r;after=false
   draft={keep:new Set(),target:r.proposal.targetDiameterMm,flagged:false}
   for(const id of r.proposal.miniature)roles.set(id,'sculpt')
   for(const id of r.proposal.supports)roles.set(id,'editable')
   for(const id of r.proposal.protected)roles.set(id,'protected')
   const rows=document.createDocumentFragment()
   for(const [i,part] of r.parts.entries()){
     const row=document.createElement('button');row.type='button'
     const can=r.proposal.selected.includes(part.id)
     row.textContent='Part '+(i+1)+' � '+(roles.get(part.id)==='sculpt'?'Miniature':can?'Shaft':'Support / base')+' � '+part.faces.toLocaleString()+' faces'
     row.onclick=()=>{focus=false;sync();tap(part.id,false)};rows.append(row)
     if(can){
       const toggle=document.createElement('button');toggle.textContent='Protect / restore shaft '+(i+1)
       toggle.onclick=()=>tap(part.id);rows.append(toggle)
     }
   }
   d('parts').replaceChildren(rows);sync()
   try{
     mesh=makeWrapPreview(d<HTMLCanvasElement>('map'),tap);mesh.load(r.parts);refresh()
   }catch{
     release()
     status('Could not display every part in 3D. No conversion can run without a complete preview.',true)
   }
 }
 async function action(fn:(ctl:AbortController)=>Promise<void>){
   if(!enabled||!bridge||task||!ready())return
   const ctl=new AbortController();task=ctl;sync()
   try{await fn(ctl)}
   catch(err){
     if(valid(ctl))status(err instanceof Error?err.message:'Could not verify these supports. No files were saved.',true)
   }finally{if(task===ctl)task=undefined;sync()}
 }
 button('open').onclick=()=>{
   if(button('open').disabled)return
   source=p.current();if(!source)return
   d('source').textContent=source.name+' � Original STL orientation and size, not the Table pose.'
   dialog.showModal()
   void action(async ctl=>{
     if(bridge?.inspectOfficial&&bridge?.convert){
       if(source!.scaled){
         status('Restore 100% scale on the Table before converting. Nothing was changed.',true)
         return
       }
       if(!verified){
         status('Checking Blender and Resin2FDM Advanced.')
         const ok=await bridge.choose()
         if(!valid(ctl))return
         if(!ok){status('Licensed Resin2FDM Advanced 1.6.1 not found or cancelled. Nothing changed.',true);return}
         verified=true
       }
       status('Reading original STL.')
       const hash=source!.hash,blob=await p.read(hash)
       if(!valid(ctl))return
       if(!blob||blob.size>100_000_084)throw Error('Use a complete binary STL with at most 2,000,000 triangles.')
       const original=new Uint8Array(await blob.arrayBuffer())
       if(!valid(ctl))return
       const unsub=bridge.onStage?.(msg=>{if(valid(ctl))status(msg)})
       let info:InspectOfficialResult
       try{
         status('Inspecting parts with Resin2FDM.')
         info=await bridge.inspectOfficial(original,hash,{autoSelectSensitivity:50})
         if(info.sourceSHA256!==hash)throw Error('Inspection did not match the original STL.')
       }finally{unsub?.()}
       if(!valid(ctl))return
       loadOfficial(info,original)
       if(import.meta.env.MODE==='toybox-generated-fixture'&&synthetic&&!fixtureConsumed){
         const selection=source?.key
         const verdict=await synthetic.prove({bytes:Array.from(original),
           roles:info.parts.map(p=>({id:p.id,role:p.role==='supports'?'support':'miniature'})),selection})
         if(verdict==='fixture-saved'&&valid(ctl)){
           fixtureConsumed=true
           setTimeout(()=>{if(!ctl.signal.aborted&&ready()&&source?.key===selection&&
             officialInfo===info&&officialBytes===original&&!task)button('run').click()},0)
         }
       }
       return
     }
     if(!verified){
       status('First use: select your local Advanced 1.6.1 ZIP. It stays on this computer.')
       const ok=await bridge!.choose()
       if(!valid(ctl))return
       if(!ok){status('Setup cancelled. Nothing changed.');return}
       verified=true
     }
     status('Checking the original and identifying the miniature, supports and base.')
     const hash=source!.hash,blob=await p.read(hash)
     if(!valid(ctl))return
     if(!blob||blob.size>17_500_084)throw Error('Use a complete binary STL with at most 350,000 triangles.')
     const original=new Uint8Array(await blob.arrayBuffer())
     if(!valid(ctl))return
     const r=await bridge!.inspect(original,hash)
     if(!valid(ctl))return
     if(r.sourceSHA256!==hash||r.proposal?.sourceSHA256!==hash)throw Error('No verified support plan for this original. Nothing changed.')
     load(r)
   })
 }
 button('close').onclick=()=>dialog.close()
 dialog.addEventListener('keydown',e=>e.stopPropagation())
 dialog.addEventListener('close',()=>{release();source=undefined;sync()})
 button('cancel').onclick=()=>{
   release();status('Cancelled. The original and Table are unchanged.');sync()
 }
 isolate.oninput=()=>{focus=false;sync();paint()}
 button('focus').onclick=()=>{focus=!focus;isolate.checked=false;picked=undefined;sync();paint()}
 button('wrong').onclick=()=>remember({...draft,flagged:true})
 button('undo').onclick=()=>{if(history.length&&!task&&!result){draft=history.pop()!;refresh()}}
 button('reset').onclick=()=>{
   if(!review||task||result)return
   history.length=0;picked=undefined;focus=isolate.checked=false
   draft={keep:new Set(),target:review.proposal.targetDiameterMm,flagged:false};refresh()
 }
 target.oninput=()=>remember({...draft,target:target.valueAsNumber/10})
 button('run').onclick=()=>void action(async ctl=>{
   if(officialInfo&&officialBytes&&bridge?.convert){
     const supRaw=d<HTMLInputElement>('opt-support').value.trim()
     const tipsRaw=d<HTMLInputElement>('opt-tips').value.trim()
     const sensRaw=50
     const opts:Record<string,unknown>={
       supportThickness:supRaw===''?null:Number(supRaw),
       tipsThickness:tipsRaw===''?null:Number(tipsRaw),
       autoSelectSensitivity:Number.isFinite(sensRaw)?sensRaw:50,
       runTipDetection:true,
       runMeshRepair:false,
     }
     opts.selectedMiniatureIndices=[...officialMini]
     const unsub=bridge.onStage?.(msg=>{if(valid(ctl))status(msg)})
     let conv:ConvertResult
     try{
       status('Running official Resin2FDM conversion in background Blender.')
       conv=await bridge.convert(officialBytes,officialInfo.sourceSHA256,opts)
     }finally{unsub?.()}
     if(!valid(ctl))return
     status('Packaging Bambu Studio A1 0.2 mm 3MF.')
     const out:Result={
       miniature:conv.miniature,supports:conv.supports,
       summary:{count:conv.summary.partCount,min:0,max:0},
     }
     const name=fileName(),project=await pack(out,name,source!.key,false,ctl.signal)
     if(!valid(ctl))return
     if(bridge.save){
       status('Choose where to save the Bambu A1 0.2 mm 3MF.')
       const bytes=new Uint8Array(await project.arrayBuffer())
       if(!valid(ctl))return
       const saved=await bridge.save(bytes,name+'.3mf')
       if(!valid(ctl))return
       if(saved.saved){
         status('Converted ('+conv.summary.miniatureFaces.toLocaleString()+' miniature faces, '+
           conv.summary.supportsFaces.toLocaleString()+' support faces) and saved to '+
           (saved.filePath||name+'.3mf')+'. Open in Bambu Studio (0.06mm High Quality @BBL A1 0.2 nozzle) and inspect sliced layers before printing.')
       }else{
         status('Save cancelled. Original files and previous exports were not changed.')
       }
     }else{
       p.download(project,name+'.3mf')
       status('Converted and packaged for Bambu Studio A1 0.2 mm. Inspect sliced layers before printing.')
     }
     return
   }
   if(!review||result||draft.flagged)return
   const {token,proposal}=review
   const plan={...proposal,targetDiameterMm:draft.target,selected:proposal.selected.filter(id=>!draft.keep.has(id)),
     supports:proposal.supports.filter(id=>!draft.keep.has(id)),protected:[...proposal.protected,...draft.keep]}
   if(!plan.selected.length)return
   status('Thickening the selected shafts and verifying the miniature, clearances and final diameters.')
   const out=await bridge!.reinforce(token,plan)
   if(!valid(ctl))return
   status('Checking A1 fit and preparing the two-part project.')
   const name=fileName(),project=await pack(out,name,source!.key,false,ctl.signal)
   if(!valid(ctl))return
   const parts=[resultPart('model',out.miniature),resultPart('supports',out.supports)]
   result={out,project,parts};after=true
   try{paint(true)}catch{
     result=undefined;after=false;paint(true)
     throw Error('The checked preview could not be drawn. No files were saved.')
   }
   const {count,min,max}=out.summary
   d('measures').textContent=count+' edited shaft'+(count===1?'':'s')+' � measured '+min.toFixed(3)+'-'+max.toFixed(3)+' mm. No new supports generated.'
   status('A1 project prepared. Check the sliced layers before printing.')
   if(valid(ctl))p.download(project,name+'.3mf')
 })
 button('compare').onclick=()=>{if(result&&!task){after=!after;paint(true);sync()}}
 button('revert').onclick=()=>{
   if(!result||task)return
   result=undefined;after=false;focus=isolate.checked=false;paint(true);sync()
   status('Checked copy discarded. Your Table never changed. Any file you saved stays on disk.')
 }
 button('a1').onclick=()=>{if(result&&ready()&&!task)p.download(result.project,fileName()+'.3mf')}
 button('pair').onclick=()=>void action(async ctl=>{
   if(!result)return
   status('Packing the aligned STLs.')
   const name=fileName(),file=await pack(result.out,name,source!.key,true,ctl.signal)
   if(!valid(ctl))return
   p.download(file,name+'-aligned.zip');status('Import both STLs together. Do not arrange them separately.')
 })
 void bridge?.available().then(x=>{enabled=x===true;sync()}).catch(()=>{})
 sync()
 return {sync}
}
