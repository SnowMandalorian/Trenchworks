import {inspectAsset,type AssetData} from './assets'
import {buildBambuA1Project} from './resin3mf'
import type {ResinRemovalRequest,ResinRemovalResult,ResinShell} from './resinRemoval'
import './resinPanel.css'

type Source = {key:string,hash:string,name:string,rotation:number,scale:number,mirror:boolean,preview:Pick<AssetData,'preview'|'bounds'>}
type Shell = ResinShell & {reason?:string}
type Response = ResinRemovalResult
type Props = {
 current:()=>Source|undefined,
 allowed:()=>boolean,
 read:(hash:string)=>Promise<Blob|undefined>,
 thumbnail:(data:Pick<AssetData,'preview'|'bounds'>,canvas:HTMLCanvasElement)=>void,
 download:(blob:Blob,name:string)=>void
}
export function mountResinPanel(p:Props) {
 const by=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById('resin-'+id) as T
 const button=(id:string)=>by<HTMLButtonElement>(id)
 const field=(id:string)=>by<HTMLInputElement>(id)
 const d=by<HTMLDialogElement>('dialog')
 const orientation=by<HTMLSelectElement>('tilt')
 const shellArea=by('shells')
 let owner:Source|undefined, generation=0, stop:AbortController|undefined
 let ready: {response:Extract<Response,{ok:true}>,preview:AssetData}|undefined
 let shells:Shell[]|undefined
 const chosen=new Set<number>()
 const state=(s:string,error=false)=>{const el=by('status');el.textContent=s;el.dataset.error=String(error)}
 const same=()=>Boolean(owner&&p.current()?.key===owner.key&&p.allowed())
 const canExport=()=>same()&&!stop&&ready
 const basename=()=>((owner?.name??'Model').replace(/\.stl$/i,'').replace(/[^a-zA-Z0-9 _.-]+/g,'_').replace(/^\.+/,'').slice(0,64)||'Model')+'-FDM'
 const signature=()=>{const f=field('companion').files?.[0];return [orientation.value,f?.name,f?.size,f?.lastModified,field('companion-confirm').checked].join('|')}
 const display=()=>{
   const file=field('companion').files?.[0]
   by('companion-confirm-row').hidden=!file
   button('check').textContent=file?'Prepare clean companion':shells?'Prepare selected shells':'Inspect supports'
   button('check').disabled=!!stop||!same()||(!!file&&!field('companion-confirm').checked)||(!file&&!!shells&&chosen.size===0)
   button('cancel').hidden=!stop
   orientation.disabled=field('companion').disabled=field('companion-confirm').disabled=!!stop
   shellArea.querySelectorAll('input').forEach(e=>e.disabled=!!stop)
   by('result').hidden=!canExport()
 }
 function resetJob(){
   generation++
   const old=stop;stop=undefined;old?.abort()
   ready=undefined
 }
 function clearChoice(){
   resetJob();shells=undefined;chosen.clear();shellArea.textContent='';shellArea.hidden=true
 }
 function showShells(rows:Shell[]){
   shells=rows;chosen.clear();shellArea.textContent=''
   if(!rows.length){shells=undefined;shellArea.hidden=true;return}
   shellArea.hidden=false
   const title=document.createElement('strong');title.textContent='Mark only the confirmed resin supports. No boxes are selected for you.'
   shellArea.append(title)
   const format=(n:number)=>Math.round(n*10)/10
   for(const shell of rows){
     const label=document.createElement('label');label.className='check'
     const check=document.createElement('input');check.type='checkbox'
     const description=document.createElement('span')
     const dims=shell.bounds.min.map((n,i)=>format(shell.bounds.max[i]-n)).join(' × ')
     description.textContent='Shell '+shell.id+' · '+dims+' mm · '+shell.faces.toLocaleString()+' triangles'+(shell.reason?' · '+shell.reason:'')
     check.onchange=()=>{resetJob();if(check.checked)chosen.add(shell.id);else chosen.delete(shell.id);state('Nothing has been removed yet.');display()}
     label.append(check,description);shellArea.append(label)
   }
 }
 function run(request:ResinRemovalRequest,ctl:AbortController):Promise<Response> {
   return new Promise((resolve,reject)=>{
     const worker=new Worker(new URL('./resinRemoval.worker.ts',import.meta.url),{type:'module'})
     const close=()=>{
       ctl.signal.removeEventListener('abort',abort)
       worker.onmessage=worker.onerror=worker.onmessageerror=null
       worker.terminate()
     }
     const abort=()=>{close();reject(new DOMException('Cancelled','AbortError'))}
     if(ctl.signal.aborted){abort();return}
     ctl.signal.addEventListener('abort',abort,{once:true})
     worker.onerror=()=>{close();reject(Error('The support check could not run. Your original is unchanged.'))}
     worker.onmessageerror=()=>{close();reject(Error('The support check returned unreadable data.'))}
     worker.onmessage=(e:MessageEvent<Response>)=>{close();resolve(e.data)}
     try{worker.postMessage(request)}catch(error){close();reject(error)}
   })
 }
 button('open').onclick=()=>{
   if(!p.allowed())return
   owner=p.current();if(!owner)return
   if(owner.mirror)return
   clearChoice();field('companion').value='';field('companion-confirm').checked=false;orientation.value='0,0'
   by('source').textContent=owner.name
   by('orientation').textContent='Uses the Table scale ('+owner.scale.toLocaleString()+'×) and turn ('+owner.rotation.toLocaleString()+'°). Centers the copy on the A1 plate; ignores Table location.'
   state('Nothing has changed.')
   d.showModal();display()
 }
 button('close').onclick=()=>d.close()
 d.addEventListener('close',()=>{clearChoice();owner=undefined;display()})
 button('cancel').onclick=()=>{
   resetJob();state('Cancelled. Your original and Table are unchanged.');display()
 }
 field('companion').onchange=()=>{field('companion-confirm').checked=false;clearChoice();state('Confirm that the clean companion is the right model.');display()}
 field('companion-confirm').onchange=()=>{clearChoice();state('The companion will be prepared as a separate copy.');display()}
 orientation.onchange=()=>{resetJob();state('Orientation changed. Run the check again before downloading.');display()}
 button('check').onclick=async()=>{
   const input=owner;if(!input||!same()||stop||button('check').disabled)return
   resetJob();const token=generation,control=new AbortController()
   const form=signature();stop=control
   const valid=()=>token===generation&&!control.signal.aborted&&same()&&signature()===form
   state('Checking full-resolution geometry…');display()
   try {
     const original=await p.read(input.hash)
     if(!valid())return
     if(!original)throw Error('Original STL could not be opened.')
     const companion=field('companion').files?.[0]
     const [x,y]=orientation.value.split(',').map(k=>Number(k)*Math.PI/180)
     const message=await run({original,inputSha256:input.hash,companion,scale:[input.scale,input.scale,input.scale],rotation:[x,y,input.rotation*Math.PI/180],removeShells:shells?[...chosen]:undefined},control)
     if(!valid())return
     if(!message.ok){
       if(message.shells)showShells(message.shells)
       state(message.reason+' Original unchanged.',true)
       return
     }
     if(message.receipt.inputSha256!==input.hash)throw Error('Original checksum was not verified.')
     const clean=await inspectAsset(new File([message.stl],basename()+'.stl'),undefined,control.signal)
     if(!valid())return
     if(clean.hash!==message.receipt.outputSha256)throw Error('The prepared copy did not match its verified checksum.')
     const {min,max}=clean.bounds
     const dimensions=min.map((n,i)=>max[i]-n)
     if(!dimensions.every(n=>Number.isFinite(n)&&n>0&&n<=256)||Math.abs(min[2])>.001)throw Error('The copy must sit on the bed and fit inside the Bambu A1’s 256 mm limits.')
     p.thumbnail(input.preview,by<HTMLCanvasElement>('original-image'))
     p.thumbnail(clean,by<HTMLCanvasElement>('output-image'))
     by('receipt').textContent=message.receipt.reason+' '+dimensions.map(n=>n.toFixed(1)).join(' × ')+' mm.'
     ready={response:message,preview:clean}
     state('Copy checked. Review both models before downloading.')
   }catch(e){
     if(valid())state((e instanceof Error?e.message:'The support check did not finish.')+' Original unchanged.',true)
   }finally{
     if(stop===control){stop=undefined;display()}
   }
 }
 button('export').onclick=()=>{
   const result=canExport();if(!result)return
   try{
     const name=basename()
     p.download(buildBambuA1Project(result.response.stl,name),name+'.3mf')
     state('Open the .3mf as a project in Bambu Studio and review the generated supports.')
   }catch(e){
     state(e instanceof Error?e.message:'The checked copy could not be exported.',true)
   }
 }
 button('stl').onclick=()=>{
   const result=canExport();if(!result)return
   p.download(new Blob([result.response.stl],{type:'model/stl'}),basename()+'.stl')
   state('Choose where to save the STL copy. Set the A1 profile and add supports in your slicer.')
 }
 return {refresh(){
   const now=p.current()
   button('open').disabled=!now||now.mirror||!p.allowed()
   button('open').title=now?.mirror?'Turn off mirroring before converting this piece.':'Prepare one copy for filament printing.'
   if(d.open&&!same()){
     clearChoice();d.close()
   }
 }}
}
