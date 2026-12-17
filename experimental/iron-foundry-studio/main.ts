import {bindResize} from './precisionPanel'
import './resinPanel.css'
import {mountAdvancedResin} from './advancedResinPanel'
import {hasResizedSource} from './precision'
import {mountSeating} from "./ferrari-ux";
import {fitPanel} from './fitPanel'
import {duplicate,members,rigid} from './assembly'
import type {PlacementPreview} from './terrain'
import './terrain.css'
import {drawShelf} from './shelf';
import './style.css';
import './tray.css';
import './studioChrome.css';
import {bindImports, importBatch} from './toyboxImport'
import {mountCollection} from './toyboxCollection'
import type {SourceCatalogMatch} from './toyboxSourceCatalog'
import {revealImports} from './shelf'
import './toyboxImport.css'
import {inspectAsset,type AssetData} from './assets';
import {openStore,createHistory,type SavedScene,type ShelfAsset,type DenseRecord,type CheckNote} from './storage';
import {createTable} from './table';
import {isReference,referenceAsset} from './references';
import {mountReferenceTray,referenceDrop as getReferenceDrop} from './referenceTray';
import './toyboxWorkshop.css';
import {checkDrop, dropPlan} from './quickDrop';
import {mountSceneList} from './scene-list';
import {mountProjects} from './projectShelf';
import {buildVisualSketch} from './toyboxSketch';
import {runGeometry,STUDIO_SOLID_FACES} from './geometry';
import "./ferrari-workbench.css";

type Piece=SavedScene['pieces'][number];
type Kind='cut'|'join'|'crop'|'flatten'|'repair'|'mend'|'export';
const by=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T;
const field=(id:string)=>by<HTMLInputElement>(id);
const btn=(id:string)=>by<HTMLButtonElement>(id);
const select=(id:string)=>by<HTMLSelectElement>(id);
const xyz=['x','y','z'] as const;
let scene:SavedScene={version:1,pieces:[],favoriteHashes:[]};
let history=createHistory(scene);
const assets=new Map<string,ShelfAsset>();
let selected:string|null=null;
let committedGeneration=0;
let revision=0, saveGeneration=0, pendingSaves=0, applying=false, saveQueue=Promise.resolve(), importAbort:AbortController|undefined;
let active:AbortController|undefined;
// Only ordinary previews can become replacements or go through print export.
let result:{asset:AssetData;revision:number;sourceIds:string[];kind:Kind}|undefined;
let denseCopy:DenseRecord|undefined, denseBusy=false, denseUnavailable=false, savingCopy=false;
let blockedMove=false;
let repairPair: string[] = [];
function phase(label: string) {
 by('edit-phase').textContent=label;
 by('edit-progress').hidden=!label;
}
function clearRepair(){
 repairPair=[];
 by('repair-actions').hidden=true;
}
const refusal="Too big for me to check safely — I won't join these two yet. Nothing has changed, and both originals are untouched.";
let storage:Awaited<ReturnType<typeof openStore>>|undefined;
let loaded=false;
let warming=false;
let projectHashes=new Set<string>();
async function refreshProjectHashes(){
 if(!storage)return;
 try{const {projects}=await storage.listProjects();projectHashes=new Set(projects.flatMap(p=>p.pieces.map(x=>x.hash)));renderShelf();}
 catch{/* A broken saved-layout index must not block the Shelf. */}
}
const ordinaryPieces=()=>scene.pieces.filter(p=>!isReference(p.hash));
async function heatPreview(hash:string) {
 const a=assets.get(hash);
 if(!a?.previewPending||!storage)return;
 try{a.preview=await storage.getPreview(hash);}
 catch{a.preview=new Float32Array(0);}
 delete a.previewPending;
}
async function warmScene(next:SavedScene) {
 for(const hash of new Set(next.pieces.map(p=>p.hash)))await heatPreview(hash);
}
function coolShelf() {
 const placedHashes=new Set(ordinaryPieces().map(p=>p.hash));
 for(const a of assets.values())if(!placedHashes.has(a.hash)&&a.preview.length) {
  a.preview=new Float32Array(0); a.previewPending=true;
 }
}
function markUsed(hash:string) {
 const s=storage,a=assets.get(hash);if(!s||!a)return;
 const stamp=Date.now();a.toybox={...a.toybox,lastUsedAt:stamp};renderShelf();
 void s.updateToybox(hash,{lastUsedAt:stamp}).catch(()=>status('Placed on Table, but the recent-use marker could not be saved.',true));
}
const status=(s:string,error=false)=>{by('status').textContent=s;by('status').dataset.error=String(error);};
function canChange(){
 if(active){
   blockedMove=true;
   status('Finish or cancel the check first — nothing has changed.');
   return false;
 }
 return loaded&&!applying&&!warming;
}
const selectedPiece=()=>scene.pieces.find(p=>p.id===selected);
const currentAsset=()=>{const p=selectedPiece();return p&&assets.get(p.hash);};
const advancedResin=mountAdvancedResin({
 current:()=>{
   const piece=selectedPiece(),a=currentAsset()
   if(!piece||!a||piece.group)return undefined
   return {key:[revision,piece.id,piece.hash].join(':'),hash:piece.hash,name:piece.label??a.name,scaled:Math.abs(piece.scale-1)>1e-4}
 },
 available:()=>loaded&&!active&&!importAbort&&!applying,
 read:async hash=>(await storage?.getSourceBlob(hash))??undefined,
 download:offerDownload,
})
const resizePanel=bindResize((id,change)=>pose(id,change),canChange,()=>{
 if(align.current())align.cancel();
 if(result||repairPair.length){invalidate();by('result').hidden=true;by('result-image').hidden=true;btn('cancel').hidden=true;}
});
const table=(()=>{try{return createTable(by('table'),pick,(id,p,fit,settle)=>fit?applyFit(fit):settle?dropMove(id,p):pose(id,{position:p}),()=>{if(align.current())align.cancel();return canChange()},(id,pos)=>align.drag(id,pos),()=>loaded&&!active&&!applying&&!warming&&!align.current(),(id,scale,position)=>pose(id,{scale,position}));}catch{by('table').textContent='3D view unavailable. Enable hardware acceleration or use a compatible graphics driver. Placement controls still work.';return {showFit:(_?:PlacementPreview)=>{},cancelDrag:()=>{},render:()=>{},dropPosition:()=>undefined,flipView:()=>{},fit:()=>{},guide:()=>{},dispose:()=>{}};}})();
const refs=mountReferenceTray({host:by('table'),add:hash=>void add(hash),refresh:()=>{if(!refs.visible&&selectedPiece()&&isReference(selectedPiece()!.hash))selected=null;render()},lock:(id,locked)=>pose(id,{locked})});
const collection=mountCollection({
 assets:()=>assets, importFile:async(file,relativePath,entryId,sourceKey)=>{
   if(!await runImport([file],undefined,{relativePath,entryId,sourceKey}))throw Error(by('status').textContent||'The model could not be imported.')
 },
 place:hash=>void add(hash),
 loadCatalog:async()=>storage?.loadDiscoveryCatalog(),
 onCatalogChanged:()=>renderShelf(),
 onSessionCategoriesChanged:()=>renderShelf(),
 saveCatalog:async csv=>{if(!storage)throw Error('Local storage is unavailable.');await storage.saveDiscoveryCatalog(csv);},
});
btn('browse-collection').onclick=()=>collection.open();
btn('import-files').onclick=()=>field('stl').click();
function applyFit(f:PlacementPreview){
 if(!canChange())return
 pose(f.pose.id,f.pose)
 select('mate').value=f.target
 select('other').value=f.target
 status((f.slide ? f.slide.note : 'Floors aligned')+'. Both pieces are still separate. Undo to move back.')
 render()
}
function view(f?:PlacementPreview){
 table.render(scene.pieces.flatMap(p=>{
   const reference=isReference(p.hash);
   if(reference&&!refs.visible)return [];
   const data=reference?referenceAsset(p.hash):assets.get(p.hash);
   return data?.preview.length?[{...(f?.pose.id===p.id?f.pose:p),positions:data.preview,minZ:data.bounds.min[2],reference,footprint:reference&&refs.footprints}]:[]
 }),selected)
 table.showFit(f)
}
const align=fitPanel({
 pieces:ordinaryPieces,selected:()=>{const p=selectedPiece();return p&&!isReference(p.hash)?p:undefined},available:canChange,
 name:p=>(scene.pieces.indexOf(p)+1)+'. '+(p.label??assets.get(p.hash)?.name??'Piece'),
 read:async hash=>(await storage?.getSourceBlob(hash))??undefined,
 preview:f=>{view(f);if(f){by<HTMLDetailsElement>('fit-tools').open=true;table.fit()}},apply:applyFit,
 group:q=>{
   const p=selectedPiece();if(!p||isReference(p.hash)||(q&&isReference(q.hash)))return
   const group=q?crypto.randomUUID():undefined
   setScene({...scene,pieces:scene.pieces.map(r=>members(p,r)||(q&&members(q,r))?{...r,group}:r)})
   status(group?'Grouped for moving, turning and copying. Each original stays separate.':'Ungrouped. Each piece can move on its own.')
 }
})
const pieceList=mountSceneList(by('pieces'),pick,(id,label)=>pose(id,{label}));
const seating = mountSeating(by("pose"), (id, position) => pose(id, { position }));
function pick(id:string){if(!canChange()||id===selected)return; invalidate();selected=id; render();if(by("status").dataset.error==="true")status("Piece selected. Your originals are unchanged.");}
function invalidate(){clearRepair();phase('');align.reset();field('embed').checked=false;revision++;const had=Boolean(active||result);active?.abort();active=undefined;result=undefined;if(had)status('Preview cleared because the table changed. Your originals are unchanged.');}
function queueSave(){
 const snapshot=structuredClone(scene),generation=++saveGeneration;
 const badge=by('save'),retry=btn('retry-save');
 pendingSaves++;
 badge.textContent='Saving…';
 badge.dataset.error='false';
 retry.hidden=true;
 saveQueue=saveQueue.then(async()=>{
   try{
     if(!storage)throw Error('Storage unavailable');
     await storage.saveScene(snapshot);
     committedGeneration=generation;
     if(generation===saveGeneration)badge.textContent='Saved on this device';
   }catch{
     // Dirty even after the transaction finishes. Retrying captures the latest
     // scene without adding an Undo entry or activating an outdated snapshot.
     if(generation===saveGeneration){
       badge.textContent='Not saved. Retry before closing to keep your changes.';
       badge.dataset.error='true';
       retry.hidden=false;
     }
   }finally{pendingSaves--;}
 });
}
btn('retry-save').onclick=()=>{if(!btn('retry-save').hidden)queueSave();};
function setScene(next:SavedScene,makeHistory=true){
 if(active){canChange();return;}
 invalidate();scene=next;if(makeHistory)history.commit(next);
 if(!scene.pieces.some(p=>p.id===selected))selected=null;
 queueSave();render();
}
function pose(id:string,change:Partial<Piece>){if(!canChange())return;const p=scene.pieces.find(p=>p.id===id);if(!p)return;
 const reference=isReference(p.hash);
 if(reference&&((p.locked&&change.locked===undefined)||change.scale!==undefined||change.group!==undefined||change.mirror!==undefined)){
  render();status(p.locked?'Unlock the reference before moving it.':'Scale references stay at their documented size.');return;
 }
 const next={...p,...change};if(!next.position.every(Number.isFinite)||!Number.isFinite(next.rotation)||!Number.isFinite(next.scale)||next.scale<0.01||next.scale>100){invalidate();render();status('Use finite coordinates and a scale from 0.01× to 100×. The last valid placement was restored.',true);return;}
 if(p.group&&(change.mirror!==undefined||change.scale!==undefined)){render();status('Ungroup before resizing or mirroring one piece.');return;}
 const pieces=rigid(scene.pieces,p,next)
 if(pieces.some(q=>!q.position.every(Number.isFinite)||!Number.isFinite(q.rotation))){render();status('Choose smaller coordinates.');return}
 setScene({...scene,pieces});
 if(!change.label)status('Placement updated. Undo to move back.')
}
function shelf({bytes,...rest}:AssetData):ShelfAsset{return {...rest,byteLength:bytes.byteLength,visualSketch:buildVisualSketch(rest.preview,rest.bounds)};}
function placed(asset:Pick<AssetData,'hash'>,position:Piece['position']=[0,0,0]):Piece{
 return {id:crypto.randomUUID(),hash:asset.hash,position,rotation:0,scale:1,mirror:false};
}
function dropMove(id:string,position:Piece['position']){
 const p=scene.pieces.find(q=>q.id===id)
 if(p&&!p.group){if(isReference(p.hash))pose(id,{position});else void settlePiece({...p,position},false);}
}
async function settlePiece(p:Piece,adding:boolean){
 if(!canChange())return
 if(importAbort){render();align.message('Wait for the import before dropping. Nothing moved.',true);return}
 const controller=new AbortController()
 const escape=(e:KeyboardEvent)=>{if(e.key==='Escape'&&active===controller)controller.abort()}
 try{
   const plan=dropPlan(p,ordinaryPieces(),assets)
   let landing={z:plan.z,onTable:true,face:true}
   if(plan.nearby.length){
     invalidate()
     const stamp=revision
     active=controller
     render();renderShelf()
     align.message('Checking the full footprint · Esc to cancel')
     window.addEventListener('keydown',escape)
     landing=await checkDrop(p,plan,assets,async hash=>(await storage?.getSourceBlob(hash))??undefined,controller.signal)
     if(active!==controller||revision!==stamp||controller.signal.aborted)return
     active=undefined
     renderShelf()
   }
   const position:Piece['position']=[p.position[0],p.position[1],landing.z]
   if(adding){
     selected=p.id
     setScene({...scene,pieces:[...scene.pieces,{...p,position}]})
     if(scene.pieces.length===1)table.fit();markUsed(p.hash);
   }else pose(p.id,{position})
   const note=landing.onTable?'Placed on the table.':landing.face?'Placed at first surface contact. Pieces stay separate.':'First contact only. Check balance and gaps.'
   status(note+' Undo to move back.')
   if(!landing.face&&!landing.onTable)align.message(note,true)
 }catch(e){
   if(controller.signal.aborted&&active!==controller)return
   if(active===controller)active=undefined
   render();renderShelf()
   const reason=controller.signal.aborted?'Drop cancelled.':e instanceof Error?e.message:'Drop unavailable.'
   const note=reason+' Nothing moved.'+(controller.signal.aborted?'':' Use Alt-drag for manual placement.')
   status(note,true);align.message(note,true)
 }finally{
   window.removeEventListener('keydown',escape)
 }
}
async function add(hash:string,drop?:DragEvent,batchOffset=0){
 const ref=referenceAsset(hash),a=ref??assets.get(hash);
 if(!canChange()||!a)return;
 const where=drop?table.dropPosition(drop,a.bounds):undefined;
 if(drop&&!where){status('Couldn’t find a surface at that angle. Try from above, or use Place on Table.');return;}
 if(a.previewPending)await heatPreview(hash);
 if(!canChange()||!a.preview.length){
  if(canChange()&&!a.preview.length){status('This display preview is unavailable. Rebuild it from the Shelf.',true);renderShelf();}
  return;
 }
 if(where&&batchOffset)where[0]+=batchOffset;
 // Tray clicks line up guides in free space, so larger vehicles never
 // hide the previous reference. Dragging still uses the cursor's surface.
 const right=ref&&!where?scene.pieces.reduce((edge,q)=>{
  const b=(referenceAsset(q.hash)??assets.get(q.hash))?.bounds;if(!b)return edge;
  const rad=q.rotation*Math.PI/180,c=Math.cos(rad),sin=Math.sin(rad);
  return Math.max(edge,...[b.min[0],b.max[0]].flatMap(x=>[b.min[1],b.max[1]].map(y=>
    q.position[0]+q.scale*((q.mirror?-x:x)*c-y*sin))));
 },-8)+8:scene.pieces.length*12;
 const p=placed(a,where??[right-a.bounds.min[0],-a.bounds.min[1],-a.bounds.min[2]]);
 if(ref)p.label=ref.name;
 if(drop&&!drop.altKey&&!ref){await settlePiece(p,true);return}
 selected=p.id;setScene({...scene,pieces:[...scene.pieces,p]});if(scene.pieces.length===1||(ref&&!drop))table.fit();
 if(!ref)markUsed(hash);
}
function referenceDrop(event:DragEvent){
 const hash=getReferenceDrop(event);
 if(!hash)return false;
 void add(hash,event);
 return true;
}
async function placeImported(hashes:string[],event:DragEvent){
 let offset=0;
 const before=scene.pieces.length;
 for(const hash of hashes.slice(0,8)){
  await add(hash,event,offset);
  const box=assets.get(hash)?.bounds;if(box)offset+=box.max[0]-box.min[0]+4;
 }
 coolShelf();renderShelf();
 const placed=scene.pieces.length-before;
 if(hashes.length>1)status(placed+' placed on Table. '+hashes.length+' available on Shelf.'+
   (hashes.length>8?' Table drops place up to eight models at a time.':''));
}
function button(text:string,fn:()=>void){const b=document.createElement('button');b.textContent=text;b.onclick=fn;return b;}
function thumbnail(a:Pick<AssetData,'preview'|'bounds'>,canvas:HTMLCanvasElement){
 const cx=canvas.getContext('2d');if(!cx)return;const data=a.preview,w=canvas.width,h=canvas.height;const min=[Infinity,Infinity],max=[-Infinity,-Infinity];
 const center=a.bounds.min.map((v,i)=>(v+a.bounds.max[i])/2);
 function point(x:number,y:number,z:number){x-=center[0];y-=center[1];z-=center[2];return [(x-y)*.866,-(x+y)*.44-z*.78];}
 for(const x of [a.bounds.min[0],a.bounds.max[0]])for(const y of [a.bounds.min[1],a.bounds.max[1]])for(const z of [a.bounds.min[2],a.bounds.max[2]])point(x,y,z).forEach((v,i)=>{min[i]=Math.min(min[i],v);max[i]=Math.max(max[i],v);});
 const k=Math.min((w-16)/Math.max(1e-9,max[0]-min[0]),(h-14)/Math.max(1e-9,max[1]-min[1]));
 const project=(off:number)=>point(data[off],data[off+1],data[off+2]).map((v,i)=>(v-(min[i]+max[i])/2)*k+[w/2,h/2][i]);
 const tris:number[]=[];for(let j=0,step=Math.max(1,Math.ceil(data.length/9/2200))*9;j+8<data.length;j+=step)tris.push(j);
 const depth=(j:number)=>data[j]+data[j+1]+data[j+3]+data[j+4]+data[j+6]+data[j+7];
 tris.sort((x,y)=>depth(y)-depth(x));
 cx.fillStyle='#303329';cx.fillRect(0,0,w,h);cx.strokeStyle='#9c8560';cx.lineWidth=.35;
 for(const j of tris){const p=project(j),q=project(j+3),r=project(j+6),side=(q[0]-p[0])*(r[1]-p[1])-(q[1]-p[1])*(r[0]-p[0]);cx.fillStyle=side>0?'#cfb895':'#998467';cx.beginPath();cx.moveTo(p[0],p[1]);cx.lineTo(q[0],q[1]);cx.lineTo(r[0],r[1]);cx.closePath();cx.fill();cx.stroke();}
}
function renderShelf(){
 collection.render();
 const missing=[...assets.values()].filter(a=>!a.preview.length&&!a.previewPending).length;
 const warning=by('preview-warning');
 warning.hidden=missing===0;
 warning.textContent=missing ? (missing===1?'One preview is':missing+' previews are')+
   ' unavailable. The saved layouts still include these pieces. Use Rebuild preview to check the local STL and restore its display.' : '';
 drawShelf({
   assets:collection.displayAssets(),favorites:scene.favoriteHashes,projectHashes,tableHashes:new Set(ordinaryPieces().map(p=>p.hash)),canMutate:()=>loaded&&!active&&!applying&&!warming,
   canRebuild:()=>loaded&&!active&&!applying&&!importAbort,
   rebuild:hash=>void rebuildPreview(hash),
   editableCategory:hash=>assets.get(hash)?.toybox?.category,
   catalogMatch:hash=>{const a=assets.get(hash);return a?collection.lookup(hash,a.byteLength):undefined},
   getPreview:async hash=>{
     const s=storage;if(!s)throw Error('The Shelf is still opening.');
     const a=assets.get(hash);return a?.preview.length?a.preview:s.getPreview(hash);
   },
   edit:async(hash,patch)=>{
     const s=storage,a=assets.get(hash);if(!s||!a||!canChange())throw Error('The Shelf is busy.');
     a.toybox=await s.updateToybox(hash,patch);renderShelf();
   },
   favoriteMany:(hashes,mark)=>{
     if(!canChange())return;
     const fav=new Set(scene.favoriteHashes);
     for(const hash of hashes)if(assets.has(hash)){if(mark)fav.add(hash);else fav.delete(hash);}
     setScene({...scene,favoriteHashes:[...fav]});renderShelf();
   },
   place:add,toggle:hash=>{
     const fav=scene.favoriteHashes.includes(hash);
     setScene({...scene,favoriteHashes:fav?scene.favoriteHashes.filter(x=>x!==hash):[...scene.favoriteHashes,hash]});
     renderShelf();
   },
 });
}
function modes(){
 const kind=select('kind').value;
 const a=currentAsset(),dense=Boolean(a&&a.triangles>STUDIO_SOLID_FACES);
 by('dense-hint').hidden=!dense;
 if(dense&&a)by('dense-hint').textContent='Dense cut/crop uses the original STL coordinates. Source Z: '+a.bounds.min[2].toFixed(3)+' to '+a.bounds.max[2].toFixed(3)+' mm. Table placement will stay put.';
 by('height-label').textContent=dense?'Source cut height (mm)':'Cut height (mm)';

 by('plane').hidden=!['cut','crop','flatten'].includes(kind);
 const p=selectedPiece(),z=field('height').valueAsNumber;
 table.guide(p&&field('show-guide').checked&&!by('plane').hidden&&Number.isFinite(z)?(dense?p.position[2]+z*p.scale:z):null);
 by('side').hidden=kind!=='cut';by('top').hidden=kind!=='crop';by('other-label').hidden=kind!=='join';
 by('consequence').hidden=!['join','mend'].includes(kind)
 by('consequence').textContent=kind==='mend'?'Preview a copy. Remove duplicate and flat, zero-area faces, correct winding and move points at crossings by up to 0.15 mm in source size.':'Create one solid from two overlapping pieces. Group keeps them separate.'
 by('seam-choice').hidden=kind!=='join'
 btn('preview').textContent=kind==='export'?'Check selected STL':'Preview edit';
}
function render(){
 advancedResin.sync();
 const piece=selectedPiece(),a=currentAsset();by('selection').textContent=piece?.label??a?.name??(piece?referenceAsset(piece.hash)?.name ?? "Piece":'No piece selected');
 const sourceWarning=by('source-revision-warning');
 const changed=Boolean(piece&&collection.sourceChanged?.(piece.hash));
 sourceWarning.hidden=!changed;
 sourceWarning.textContent=changed?'Source changed since saved; layout uses pinned copy.':'';
 const locked=Boolean(active||warming);
 const reference=Boolean(piece&&isReference(piece.hash));
 refs.render(piece,loaded&&!locked&&!applying&&!importAbort);
 seating.render(reference?undefined:piece, ordinaryPieces(), assets, locked || !loaded || applying || !!importAbort);
 by<HTMLFieldSetElement>('pose').disabled=!piece||locked||Boolean(piece?.locked);
 field('stl').disabled=!loaded||locked||!!importAbort;
 btn('import-files').disabled=field('stl').disabled;
 by('tray-empty').hidden=!!piece;
 by('pose').hidden=!piece;
 by('fit-tools').hidden=!piece||reference||ordinaryPieces().length < 2;
 by('mesh-tools').hidden=!piece||reference;
 by('resin-launch').hidden=!piece||reference||!!piece.group;
 by('table-guidance').dataset.locked=String(locked);
 by('table-guidance').textContent=locked?'Checking. Editing is paused; you can still orbit and zoom.':scene.pieces.length?'Drop files to place more pieces.':'Drop files here to add and place them.';
 by<HTMLFieldSetElement>('tools').disabled=!piece||locked||Boolean(importAbort)||!!piece.group||reference;
 btn('mirror').disabled=field('scale').disabled=!!piece?.group||reference;
 btn('remove').disabled=!!piece?.group||!!piece?.locked;
 align.render(locked||!loaded||applying)
 btn('undo').disabled=locked||!history.canUndo;btn('redo').disabled=locked||!history.canRedo;
 btn('preview').disabled=false;
 if(piece){xyz.forEach((v,i)=>field(v).value=String(piece.position[i]));field('angle').value=String(piece.rotation);field('scale').value=String(piece.scale);}
 resizePanel.render(piece,a,Boolean(a&&a.triangles>STUDIO_SOLID_FACES));
 btn('mirror').setAttribute('aria-pressed',String(Boolean(piece?.mirror)));
 const old=select('other').value;
 select('other').replaceChildren(...scene.pieces.flatMap((p,i)=>p.id===selected||isReference(p.hash)?[]:[new Option((i+1)+'. '+(p.label??assets.get(p.hash)?.name??'Piece'),p.id)]));
 if(Array.from(select('other').options).some(o=>o.value===old))select('other').value=old;
 pieceList.render(scene.pieces,assets,selected,locked||!loaded);
 by('count').textContent=scene.pieces.length+' '+(scene.pieces.length===1?'piece':'pieces');
 view(align.current());
 by('cancel').hidden=!active||savingCopy;
 by('dense-copy').hidden=!denseCopy;
 by('dense-unavailable').hidden=!denseUnavailable;
 for(const id of ['dense-discard','dense-remove','dense-retry'])btn(id).disabled=locked||denseBusy;
 by('result').hidden=!result;by('result-image').hidden=!result;
 btn('apply').hidden=result?.kind==='export';
 btn('oversize').hidden=!result||result.kind!=='join'||fitToA1(result.asset)||Math.abs(result.asset.bounds.min[2])>.001;
 if(result)thumbnail(result.asset,by<HTMLCanvasElement>('result-image'));
 modes();
}
function friendly(e:unknown){
 const m=e instanceof Error?e.message:String(e);const lower=m.toLowerCase();
 if(/^(Surface check incomplete|Geometry timed out)/.test(m))return m;
 if(/new seam|Crossing surfaces|local repair|Crossings remain|cavities|changed too much/i.test(m))return m;
 if(/missing or incomplete|missing original/i.test(m))return 'I couldn’t read the whole original STL. Keep your source file and try a verified backup.';
 if(/checksum/i.test(m))return 'The saved original didn’t match its checksum. The model on the Table is unchanged.';
 if(/limit|too (large|many)|memory|budget/.test(lower))return 'This edit exceeds the tested size limit. Try a smaller section or keep the mesh as a reference.';
 if(/already consistent/.test(lower))return 'Face winding is already consistent. No changes needed.';
 if(/repair.*(unsupported|not)|not.*repair/i.test(m))return 'This problem is beyond face winding repair. Repair a copy in your slicer, then import it again.';
 if(/one connected shell|loose pieces/.test(lower))return 'This file contains several unconnected shells. Separate the pieces in your slicer and import the part you want to edit.';
 if(/kernel changed|changed a source vertex|retained face/.test(lower))return 'The geometry engine could not preserve detail outside the edit. Try a different cut or leave this file as a reference.';
 if(/overlap|disjoint|just-touching/.test(lower))return 'The pieces need to overlap as solids, not just touch. Move one slightly into the other and try again.';
 if(/plane|cut height|range|crop/.test(lower))return 'The tool could not verify this cut. Move the cut height inside the piece, away from an existing flat face, and try again.';
 if(/manifold|solid|edge|winding|facet|seam|degenerate/.test(lower))return 'The tool could not verify a closed solid. Try a different cut or check the source mesh in your slicer.';
 if(/build plate|a1|footprint|z=0/.test(lower))return 'The output did not pass the build-plate check. Seat it on the bed or make the scene smaller.';
 return 'The operation could not be verified. Try one piece or a different cut.';
}
function showNote(kind:CheckNote,text:string){
 by('check-history').hidden=false;
 const el=by(kind==='cancel'?'last-cancel':'last-refusal');
 if(kind==='refusal')by('refusal-history').hidden=false;
 el.textContent=text;el.hidden=false;
}
function refuseJoin(info:(ShelfAsset|undefined)[],memory=false){
 status(refusal,true);
 const why=memory?'Not enough memory to verify safely. ':'No solve started. ';
 record('refusal','Join refused — nothing changed. '+why+info.map(a=>a!.name).join(' + '));
}
function historyWarning(){
 by('check-history').hidden=false;
 by('history-warning').textContent='Some check history could not be saved or read.';
 by('history-warning').hidden=false;
}
function record(kind:CheckNote,text:string){
 showNote(kind,text);
 pendingSaves++;
 void storage!.saveNote(kind,text).catch(historyWarning).finally(()=>{pendingSaves--;});
}

async function checkCopy(copy:DenseRecord,signal?:AbortSignal){
 const source=assets.get(copy.sourceSha256);
 if(!source)throw Error('Missing original');
 const inspected=await inspectAsset(new File([copy.file],copy.name),undefined,signal);
 if(inspected.hash!==copy.sha256||inspected.triangles!==copy.facets||
    xyz.some((_,i)=>inspected.bounds.min[i]!==copy.bounds.min[i]||inspected.bounds.max[i]!==copy.bounds.max[i]))
   throw Error('Dense working file did not match its receipt.');
 return shelf(inspected);
}
function displayCopy(copy:DenseRecord,info:ShelfAsset){
 denseCopy=copy;
 const from=assets.get(copy.sourceSha256)!;
 by('dense-name').textContent=copy.name;
 by('dense-description').textContent=copy.facets.toLocaleString()+' triangles · '+from.name+
    (from.creator?' by '+from.creator:'')+'. Source coordinates only. Your Table and original are unchanged.';
 thumbnail(info,by<HTMLCanvasElement>('dense-image'));
}
async function openTray(){
 if(!storage||denseBusy||active)return;
 denseBusy=true;render();
 try{
   const saved=await storage.getDenseCopy();
   if(saved)displayCopy(saved,await checkCopy(saved));
   else denseCopy=undefined;
   if(denseUnavailable)status(saved?'Saved working copy recovered. Your Table is unchanged.':'Tray reopened. No working copy is saved.');
   denseUnavailable=false;
 }catch{denseUnavailable=true;}
 finally{denseBusy=false;render();}
}
function offerDownload(file:Blob,name:string){
 const url=URL.createObjectURL(file);const a=document.createElement('a');
 a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);
}
btn('dense-download').onclick=()=>{
 if(denseCopy)offerDownload(denseCopy.file,denseCopy.name);
};
btn('dense-retry').onclick=()=>void openTray();
btn('dense-discard').onclick=()=>{if(canChange())by('dense-confirm').hidden=false;};
btn('dense-keep').onclick=()=>{by('dense-confirm').hidden=true;};
btn('dense-remove').onclick=async()=>{
 if(!storage||denseBusy||!denseCopy||!canChange())return;
 denseBusy=true;render();
 try{
   await storage.discardDenseCopy(denseCopy.id);
   denseCopy=undefined;status('Working copy discarded. Your Table and original are unchanged.');
 }catch{denseUnavailable=true;denseCopy=undefined;}
 finally{denseBusy=false;by('dense-confirm').hidden=true;render();}
};

async function preview(){
 const piece=selectedPiece();if(!piece||active||applying||importAbort||resizePanel.pending())return;
 clearRepair();
 const kind=select('kind').value as Kind;
 const p2=scene.pieces.find(p=>p.id===select('other').value);
 if(isReference(piece.hash)||(kind==='join'&&p2&&isReference(p2.hash))){status('Scale references are not printable terrain and cannot be edited or joined.',true);return;}
 if(kind==='join'&&!p2){status('Place a second piece on the table, then choose it to join. Your model is unchanged.',true);return;}
 if(piece.group||(kind==='join'&&p2?.group)){status('Ungroup before editing a member. Nothing changed.');return}
 align.cancel()
 const src=kind==='join'?[piece,p2!]:[piece];
 if(kind==='join'&&field('embed').checked){
   const fit=align.contact(piece,p2!)
   if(!fit){status('Snap the two openings flush first. The Table is unchanged.');return}
   const [x,y,z]=piece.position,a=fit.angle*Math.PI/180
   src[0]={...piece,position:[x-.2*Math.cos(a),y-.2*Math.sin(a),z]}
 }
 const z=field('height').valueAsNumber,maxZ=field('max-z').valueAsNumber;
 if((['cut','crop','flatten'].includes(kind)&&!Number.isFinite(z))||(kind==='crop'&&(!Number.isFinite(maxZ)||z>=maxZ))){status('Enter valid cut heights first. Your model is unchanged.',true);return;}
 const info=src.map(p=>assets.get(p.hash));
 if(info.some(a=>!a)||!storage){status('Original not found. Your Table is unchanged.',true);return;}
 const dense=info.reduce((n,a)=>n+(a?.triangles??0),0)>STUDIO_SOLID_FACES;
 if(dense){
   if(kind==='join'){
     refuseJoin(info);
     return;
   }
   if(kind!=='cut'&&kind!=='crop'){
     status('Try Cut here or Keep between two planes for a dense working copy. Your model is unchanged.',true);return;
   }
   if(denseBusy){status('Wait for your Tray to open first. Nothing has changed.');return;}
   if(denseUnavailable){
     status("Couldn't read your Tray — nothing was deleted.",true);
     by('dense-unavailable').scrollIntoView({block:'nearest'});return;
   }
   if(denseCopy){
     status('Discard the saved working copy first. Download it if you want to keep it. Nothing has changed.');
     by('dense-copy').scrollIntoView({block:'nearest'});return;
   }
 }
 const stamp=revision,controller=new AbortController();
 phase('Reading original geometry');
 table.cancelDrag();active=controller;blockedMove=false;result=undefined;render();renderShelf();
 status(kind==='join'?'Checking the joined copy carefully. This can take a minute. Your originals are untouched.':'Checking the original geometry. Your originals are untouched.');
 by('cancel').scrollIntoView({block:'nearest'});
 try{
   const source=info[0]!.name.replace(/\.stl$/i,'');
   if(dense&&(kind==='cut'||kind==='crop')){
     const blob=await storage.getSourceBlob(piece.hash);
     if(!blob)throw Error('Missing original');
     if(active!==controller||revision!==stamp)return;
     const {runDense}=await import('./denseRun');
     if(active!==controller||revision!==stamp)return;
     const op=kind==='cut'?{kind:'cut' as const,z,keep:select('keep').value as 'above'|'below'}:{kind:'crop' as const,z,maxZ};
     phase('Processing dense source');
     const sliced=await runDense(new File([blob],info[0]!.name),op,controller.signal,message=>{
       if(active===controller&&revision===stamp&&!blockedMove)status(message);
     });
     if(sliced.sourceSha256!==piece.hash)throw Error('Local source checksum mismatch.');
     const copy={...sliced,op,id:crypto.randomUUID(),name:source+'-'+kind+'-working.stl'};
     phase('Verifying the working copy');
     const checked=await checkCopy(copy,controller.signal);
     if(active!==controller||revision!==stamp)return;
     // Verification has finished. Do not promise cancellation mid-commit.
     savingCopy=true;by('cancel').hidden=true;phase('Saving the working copy');
     status('Saving your working copy…');
     try{await storage.saveDenseCopy(copy);}
     catch{denseUnavailable=true;status('Could not save the working copy. Check the Tray before retrying. Your original is unchanged.',true);return;}
     finally{savingCopy=false;}
     displayCopy(copy,checked);
     status('Working copy saved in the Tray. The original is still on the Table.');
     render();by('dense-copy').scrollIntoView({block:'nearest'});return;
   }
   const parts=await Promise.all(src.map(async p=>{const a=await storage!.getAsset(p.hash);if(!a)throw Error('Missing original');return {...p,bytes:a.bytes};}));
   if(active!==controller||revision!==stamp)return;
   phase(kind==='join'?'Joining and checking the seam':kind==='mend'?'Repairing a separate copy':'Checking full-resolution geometry');
   let details:Record<string,number>={}
   const bytes=await runGeometry({kind,parts,z,maxZ,keep:select('keep').value as 'above'|'below'},controller.signal,d=>details=d);
   if(active!==controller||revision!==stamp)return;
   phase('Inspecting the new STL');
   const processed=await inspectAsset(new File([bytes],source+'-'+kind+'.stl'),undefined,controller.signal);
   const edited={...processed,edit:{kind,parents:src.map(p=>p.hash),recipe:JSON.stringify({kind,details,frame:kind==='mend'?'local':'world',z,keep:select('keep').value,maxZ,transforms:src.map(({hash,position,rotation,scale,mirror})=>({hash,position,rotation,scale,mirror}))})}};
   if(active!==controller||revision!==stamp)return;
   result={asset:edited,revision:stamp,sourceIds:src.map(p=>p.id),kind};
   const onBed=Math.abs(edited.bounds.min[2])<.001;
   const changes=kind==='mend'?`Resolved ${details.crossings} crossing pair${details.crossings===1?'':'s'} · ${details.moved} point${details.moved===1?'':'s'} moved up to ${details.max.toFixed(5)} mm · ${details.reversed} faces reversed · ${details.duplicates} duplicates and ${details.degenerate} zero-area triangles removed. Closed, no remaining crossings. Download uses original size and coordinates. `:kind==='join'?`One closed solid · no crossings · ${details.restored} protected faces restored. ${fitToA1(edited)?'':'Outside A1 limits. Split or resize before printing. '}`:''
   status('Preview ready. '+changes+'You haven’t changed the table.\n'+edited.triangles.toLocaleString()+' triangles · '+(onBed?'seated at Z = 0':'not seated at Z = 0')+'. Check scale and supports in your slicer.');
 }catch(e){
   if(active!==controller||revision!==stamp||controller.signal.aborted)return;
   console.warn('Edit refused',e);
   if(kind==='join'&&/Crossing surfaces/i.test(String(e))){
     repairPair=src.map(p=>p.id);
     by('repair-actions').hidden=false;
     btn('repair-first').textContent='Preview repair: '+(piece.label||info[0]!.name);
     btn('repair-second').textContent='Preview repair: '+(p2!.label||info[1]!.name);
   }
   if(kind==='join'&&/out of memory|not enough memory|allocation failed|bad_alloc|cannot enlarge memory|memory budget/i.test(String(e))){
     refuseJoin(info,true);
   }else status(friendly(e)+(/checksum/i.test(String(e))?'':' Your models are unchanged.'),true);
 }
 finally{if(active===controller){active=undefined;phase('');render();renderShelf();if(result||repairPair.length)by('job').scrollIntoView({block:'nearest',behavior:'instant'});}}
}
function fitToA1(a:AssetData){return Math.abs(a.bounds.min[2])<.001&&a.bounds.min.every((n,i)=>a.bounds.max[i]-n<=256);}
async function apply(){
 const output=result;if(!output||output.revision!==revision||!storage||output.kind==='export'||applying)return;
 applying=true;const workspace=document.querySelector('main')!;workspace.inert=true;btn('apply').disabled=true;
 status('Saving the working copy and updating the table…');
 try{
   await storage.putAsset(output.asset);
   if(!assets.has(output.asset.hash))assets.set(output.asset.hash,shelf(output.asset));
   if(result!==output||revision!==output.revision){status('Working copy saved to the Shelf. The table is unchanged.');return;}
   const replacement=placed(output.asset)
   if(output.kind==='mend'){
     const parent=scene.pieces.find(p=>p.id===output.sourceIds[0])!
     Object.assign(replacement,{position:parent.position,rotation:parent.rotation,scale:parent.scale,mirror:parent.mirror})
   }
   selected=replacement.id;
   const pieces=scene.pieces.flatMap(p=>p.id===output.sourceIds[0]?[replacement]:output.sourceIds.includes(p.id)?[]:[p]);
   // All awaited work is complete. Derive control availability once with the
   // final state while the workspace remains inert until this stack unwinds.
   applying=false;
   setScene({...scene,pieces});
   status('Replaced on Table. Working copy saved on the Shelf. Undo restores the previous placement.');
 }catch{status('Could not save this result. The table and originals are unchanged.',true);}
 finally{applying=false;workspace.inert=false;btn('apply').disabled=false;renderShelf();}
}
function download(){
 const out=result;if(!out||out.revision!==revision||applying)return;
 if(!fitToA1(out.asset)){status('Not exported: the mesh must sit at Z = 0 and fit within 256 mm on every axis. Your originals are unchanged.',true);return;}
 // A local repair preserves the original frame; never imply Table scaling on it.
 const name=hasResizedSource(out.asset.edit)?out.asset.name.replace(/\.stl$/i,'-resized.stl'):out.asset.name;
 offerDownload(new Blob([out.asset.bytes],{type:'model/stl'}),name);
 status('Choose where to save the STL. Digital checks are not a print test. Review supports and orientation in your slicer.');
}
// Native disabled controls reject keyboard activation; explain pointer attempts
// without blocking empty-space orbit, panning, zooming or Shelf filters.
document.addEventListener('pointerdown',e=>{
 if(active&&e.target instanceof Element&&e.target.closest('#pieces button,#pose,#tools,#undo,#redo,#assets button:disabled,#import-files'))canChange();
},true);
async function rebuildPreview(hash:string){
 const entry=assets.get(hash), s=storage;
 if(!entry||entry.preview.length||!s||!canChange()||importAbort)return;
 const controller=new AbortController();importAbort=controller;
 const progress=by<HTMLProgressElement>('progress'), cancel=btn('cancel-import');
 progress.value=0;progress.hidden=false;cancel.hidden=false;cancel.textContent='Cancel preview rebuild';
 render();renderShelf();
 status('Checking the original STL for '+entry.name+'…');
 try{
   const source=await s.getSourceBlob(hash);
   controller.signal.throwIfAborted();
   if(!source||source.size!==entry.byteLength)throw Error('The local original STL is missing or incomplete.');
   const rebuilt=await inspectAsset(new File([source],entry.name),p=>{progress.value=p;},controller.signal);
   controller.signal.throwIfAborted();
   if(rebuilt.hash!==hash)throw Error('The local original STL did not match its checksum.');
   // The check is finished. Do not offer cancellation mid-transaction.
   cancel.hidden=true;
   status('Saving rebuilt preview…');
   assets.set(hash,await s.rebuildPreview(rebuilt));
   status('Preview rebuilt. The original STL and its placements were not changed.');
 }catch(e){
   status(controller.signal.aborted?'Preview rebuild cancelled. Nothing was changed.' :
     'Preview not rebuilt. '+(e instanceof Error?e.message:'Could not read the local STL.')+' No original or placement was written.',
     !controller.signal.aborted);
 }finally{
   importAbort=undefined;progress.hidden=true;cancel.hidden=true;cancel.textContent='Cancel import';
   render();renderShelf();
 }
}
async function runImport(roots:Parameters<typeof importBatch>[0],drop?:DragEvent,
 source?:{relativePath:string;entryId?:string;sourceKey?:string}){
 if(importAbort){status('Another import is running. Drop these files again when it finishes.',true);return}
 if(!canChange()||!storage)return
 const store=storage,controller=new AbortController(),signal=controller.signal
 const progress=by<HTMLProgressElement>('progress'),cancel=btn('cancel-import')
 const accepted=new Set<string>()
 let imported=0,refreshed=0,duplicates=0,failed=0,firstError=''
 const issue=(path:string,error:unknown)=>{
   failed++
   if(!firstError)firstError=path+': '+(error instanceof Error?error.message:'Could not read this model.')
 }
 importAbort=controller
 render()
 progress.hidden=false
 progress.removeAttribute('value')
 progress.setAttribute('aria-label','Overall import progress')
 cancel.hidden=false
 try{
   const count=await importBatch(roots,signal,n=>status('Scanning folders… '+n+' models found.'),issue,
    async({file,sourcePath,part},index,total)=>{
      const reading=(p:number)=>{
        progress.value=(index+p)/total
        status((index+1)+' / '+total+' · '+file.name+' · '+Math.round(p*100)+'%')
      }
      reading(0)
      const a=await inspectAsset(file,reading,signal)
      signal.throwIfAborted()
      if(part&&a.hash!==part.hash)throw Error('The collection checksum did not match.')
      const old=assets.get(a.hash)
      const verified:SourceCatalogMatch|undefined=collection.lookup(a.hash,a.bytes.byteLength)
      const tags=part??verified
      const newSource=source?.entryId?[source.entryId]:undefined
      const prior=source?.sourceKey?collection.latestSource(source.sourceKey):undefined
      const verifiedSources=source?.sourceKey&&source.entryId?
        [{key:source.sourceKey,version:source.entryId,path:source.relativePath,
          checkedAt:Math.max(Date.now(),(prior?.checkedAt??0)+1)}]:undefined
      const warm=!!drop&&accepted.size<8
      if(!old){
        const entry={...a,creator:tags?.creator,sourceUrl:tags?.sourceUrl,catalog:tags?.catalog,
          toybox:{importedAt:Date.now(),sourcePath:source?.relativePath??sourcePath,sourceEntryIds:newSource,verifiedSources}}
        await store.putAsset(entry)
        const row=shelf(entry)
        assets.set(a.hash,warm?row:{...row,previewPending:true,preview:new Float32Array(0)})
        imported++
      }else{
        let row=old
        if(a.triangles>120_000){
          const updated=await store.refreshPreview(a)
          if(updated){row=updated;refreshed++}
        }
        if(tags)row=(await store.enrichShelf(a.hash,tags))??row
        const toybox=await store.updateToybox(a.hash,{incrementDuplicate:true,...(verifiedSources?{verifiedSources}:{}),sourceEntryIds:newSource??old.toybox?.sourceEntryIds})
        if(old.previewPending&&!warm)row={...row,previewPending:true,preview:old.preview}
        if(old.previewPending&&warm)row={...row,previewPending:false,preview:a.preview}
        assets.set(a.hash,{...row,toybox})
        duplicates++
      }
      accepted.add(a.hash)
    })
   if(!count&&!failed)issue('Nothing imported',Error('No STL files found.'))
 }catch(e){if(!signal.aborted)issue('Import stopped',e)}
 finally{
   importAbort=undefined
   progress.hidden=true
   cancel.hidden=true
   if(accepted.size)revealImports([...accepted])
   render()
   renderShelf()
 }
 if(signal.aborted){status('Import cancelled. Models already saved remain on the Shelf. Your table is unchanged.');return}
 const summary=imported?imported+' new model'+(imported===1?'':'s')+' on the Shelf.':
   refreshed?'Updated '+refreshed+' display preview'+(refreshed===1?'':'s')+'.':
   duplicates?'Already on the Shelf.':''
 if(failed){status(firstError+' '+(failed>1?'('+failed+' issues) ':'')+summary+' The table is unchanged.',true);return}
 status(summary+(imported&&duplicates?' '+duplicates+' duplicate'+(duplicates===1?'':'s')+' skipped.':''))
 if(drop&&accepted.size)void placeImported([...accepted],drop)
 return accepted.size>0
}
bindImports(field('stl'),document.querySelector<HTMLElement>('.shelf')!,by('table'),async(roots,drop)=>{await runImport(roots,drop)})
btn('cancel-import').onclick=()=>importAbort?.abort()
by('table').ondragover=e=>e.preventDefault()
by('table').ondrop=e=>{
 e.preventDefault()
 if(e.dataTransfer?.types.includes('Files')||importAbort||referenceDrop(e))return
 const hash=e.dataTransfer?.getData('application/x-ifs-asset')
 if(hash)add(hash,e)
}
xyz.forEach((v,i)=>{field(v).onchange=()=>{const p=selectedPiece();if(!p)return;const pos=[...p.position] as Piece['position'];pos[i]=field(v).valueAsNumber;pose(p.id,{position:pos});};});
for(const id of [...xyz,'angle','scale'])field(id).oninput=()=>{if(!canChange())return;if(result){invalidate();by('result').hidden=true;by('result-image').hidden=true;btn('cancel').hidden=true;by<HTMLFieldSetElement>('tools').disabled=false;}btn('preview').disabled=resizePanel.pending()||!['x','y','z','angle','scale'].every(k=>Number.isFinite(field(k).valueAsNumber))||field('scale').valueAsNumber<0.01||field('scale').valueAsNumber>100;};
for(const [id,key] of [['angle','rotation'],['scale','scale']] as const)field(id).onchange=()=>{const p=selectedPiece();if(p)pose(p.id,{[key]:field(id).valueAsNumber});};
btn('turn').onclick=()=>{const p=selectedPiece();if(p)pose(p.id,{rotation:(p.rotation+15)%360});};
btn('mirror').onclick=()=>{const p=selectedPiece();if(p)pose(p.id,{mirror:!p.mirror});};
btn('snap').onclick=()=>{const p=selectedPiece();if(p)pose(p.id,{position:[Math.round(p.position[0]/10)*10,Math.round(p.position[1]/10)*10,p.position[2]]});};
btn('duplicate').onclick=()=>{if(!canChange())return;const p=selectedPiece();if(p){const copies=duplicate(scene.pieces,p);selected=copies[0].id;setScene({...scene,pieces:[...scene.pieces,...copies]});}};
btn('remove').onclick=()=>{if(selected&&!selectedPiece()?.locked)setScene({...scene,pieces:scene.pieces.filter(p=>p.id!==selected)});};
async function showHistory(direction:'undo'|'redo'){
 if(!canChange()||importAbort)return;
 const next=history[direction]();if(!next)return;
 warming=true;render();
 try{await warmScene(next);setScene(next,false);coolShelf();}
 finally{warming=false;render();renderShelf();}
 status(direction==='undo'?'Undone.':'Redone.');
}
btn('undo').onclick=()=>void showHistory('undo');
btn('redo').onclick=()=>void showHistory('redo');
btn('fit').onclick=()=>table.fit();
function presentation(on:boolean){
 document.body.classList.toggle('toybox-presentation',on);
 btn('present').hidden=on;btn('leave-presentation').hidden=!on;
 btn(on?'leave-presentation':'present').focus();
}
btn('present').onclick=()=>presentation(true);
btn('leave-presentation').onclick=()=>presentation(false);
window.addEventListener('keydown',e=>{if(e.key==='Escape'&&document.body.classList.contains('toybox-presentation'))presentation(false);});
btn('flip-view').onclick=()=>table.flipView();
select('kind').onchange=()=>{if(canChange()){invalidate();render();}};
field('show-guide').onchange=()=>modes();
for(const id of ['height','max-z','keep','other'])by(id).addEventListener(['height','max-z'].includes(id)?'input':'change',()=>{if(canChange()){invalidate();render();}});
field('embed').onchange=()=>{const checked=field('embed').checked;invalidate();field('embed').checked=checked;render()}
btn('oversize').onclick=()=>{
 if(!result||result.kind!=='join'||result.revision!==revision||applying||btn('oversize').hidden)return
 offerDownload(new Blob([result.asset.bytes],{type:'model/stl'}),'Oversized-'+result.asset.name)
 status('Working copy only. This exceeds the A1 plate. Split or resize before printing.')
}
// Crossing surfaces can occur within either original, independent of placement.
for(const [i,key] of ['repair-first','repair-second'].entries()){
 btn(key).onclick=()=>{
   const id=repairPair[i];
   if(!id||!canChange()||importAbort||!scene.pieces.some(p=>p.id===id&&!p.group))return;
   pick(id);select('kind').value='mend';invalidate();render();void preview();
 };
}
btn('preview').onclick=()=>void preview();btn('apply').onclick=()=>void apply();btn('export').onclick=download;
btn('dismiss').onclick=()=>{if(!canChange())return;invalidate();render();status('Preview closed. Your models are unchanged.');};
btn('cancel').onclick=()=>{
 if(!active||savingCopy)return;
 const name=currentAsset()?.name??'selected original';
 invalidate();render();renderShelf();
 status('Check cancelled — nothing changed.');
 record('cancel','Check cancelled — nothing changed. '+name);
};
window.addEventListener('beforeunload',e=>{if(pendingSaves||committedGeneration!==saveGeneration||applying||savingCopy){e.preventDefault();e.returnValue='';}});
field('stl').disabled=true;renderShelf();render();
openStore().then(async s=>{
 storage=s;
 const old=await s.loadScene();
 const items=await s.getShelfIndex(new Set(old?.pieces.map(p=>p.hash)));for(const a of items)assets.set(a.hash,a);
 await Promise.all((['cancel','refusal'] as const).map(async kind=>{
   try{const text=await s.getNote(kind);if(text)showNote(kind,text);}catch{historyWarning();}
 }));
 if(old)scene=old;history=createHistory(scene);loaded=true;void collection.init();field('stl').disabled=false;by('save').textContent='Local workspace';renderShelf();render();if(old?.pieces.length)table.fit();void openTray();
 void refreshProjectHashes();
 mountProjects({store:s,assets,scene:()=>scene,revision:()=>revision,onSave:()=>void refreshProjectHashes(),sourceChanged:hash=>collection.sourceChanged?.(hash)??false,
  ready:()=>loaded&&!active&&!applying&&!importAbort&&!savingCopy&&!denseBusy&&!result&&!pendingSaves&&!warming,
  activate:async next=>{
   if(!canChange())return false;
   warming=true;table.cancelDrag();render();
   try{await warmScene(next);selected=null;setScene(next);coolShelf();table.fit();return true;}
   finally{warming=false;renderShelf();render();}
  },status});
}).catch(e=>{console.warn('Workspace unavailable',e);by('save').textContent='Local storage unavailable';status('Cannot open the local workspace. This preview will not edit or save until local storage works.',true);});
