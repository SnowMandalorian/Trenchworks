import './style.css';
import {catalogParts,type CatalogPart} from './catalog';
import {inspectAsset,type AssetData} from './assets';
import {openStore,createHistory,type SavedScene,type ShelfAsset} from './storage';
import {createTable} from './table';
import {runGeometry,STUDIO_SOLID_FACES} from './geometry';

type Piece=SavedScene['pieces'][number];
type Kind='cut'|'join'|'crop'|'flatten'|'repair'|'export';
const by=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T;
const field=(id:string)=>by<HTMLInputElement>(id);
const btn=(id:string)=>by<HTMLButtonElement>(id);
const select=(id:string)=>by<HTMLSelectElement>(id);
const xyz=['x','y','z'] as const;
let scene:SavedScene={version:1,pieces:[],favoriteHashes:[]};
let history=createHistory(scene);
const assets=new Map<string,ShelfAsset>();
let selected:string|null=null;
let revision=0, saveGeneration=0, pendingSaves=0, applying=false, saveQueue=Promise.resolve(), importAbort:AbortController|undefined;
let active:AbortController|undefined;
let result:{asset:AssetData;revision:number;sourceIds:string[];kind:Kind;dense?:boolean}|undefined;
let storage:Awaited<ReturnType<typeof openStore>>|undefined;
let loaded=false;
const status=(s:string,error=false)=>{by('status').textContent=s;by('status').dataset.error=String(error);};
const selectedPiece=()=>scene.pieces.find(p=>p.id===selected);
const currentAsset=()=>{const p=selectedPiece();return p&&assets.get(p.hash);};
const table=(()=>{try{return createTable(by('table'),pick,(id,p)=>pose(id,{position:p}));}catch{by('table').textContent='3D view unavailable. Enable hardware acceleration or use a compatible graphics driver. Placement controls still work.';return {render:()=>{},fit:()=>{},guide:()=>{},dispose:()=>{}};}})();
function pick(id:string){if(applying||id===selected)return; invalidate();selected=id; render();}
function invalidate(){revision++;const had=Boolean(active||result);active?.abort();active=undefined;result=undefined;if(had)status('Preview cleared because the table changed. Your originals are unchanged.');}
function queueSave(){
 const snapshot=structuredClone(scene),generation=++saveGeneration;
 pendingSaves++;
 by('save').textContent='Saving…';
 saveQueue=saveQueue.catch(()=>{}).then(async()=>{if(!storage)throw Error('Storage unavailable');await storage.saveScene(snapshot);if(generation===saveGeneration)by('save').textContent='Saved on this device';}).catch(()=>{if(generation===saveGeneration)by('save').textContent='Not saved. Local storage could not write this change.';}).finally(()=>{pendingSaves--;});
}
function setScene(next:SavedScene,makeHistory=true){
 invalidate();scene=next;if(makeHistory)history.commit(next);
 if(!scene.pieces.some(p=>p.id===selected))selected=null;
 queueSave();render();
}
function pose(id:string,change:Partial<Piece>){if(!loaded||applying)return;const p=scene.pieces.find(p=>p.id===id);if(!p)return;const next={...p,...change};if(!next.position.every(Number.isFinite)||!Number.isFinite(next.rotation)||!Number.isFinite(next.scale)||next.scale<0.01||next.scale>100){invalidate();render();status('Use finite coordinates and a scale from 0.01× to 100×. The last valid placement was restored.',true);return;}
 setScene({...scene,pieces:scene.pieces.map(item=>item.id===id?next:item)});
}
function shelf({bytes,...rest}:AssetData):ShelfAsset{return {...rest,byteLength:bytes.byteLength};}
function placed(asset:Pick<AssetData,'hash'>,position:Piece['position']=[0,0,0]):Piece{
 return {id:crypto.randomUUID(),hash:asset.hash,position,rotation:0,scale:1,mirror:false};
}
function add(hash:string){
 const a=assets.get(hash);if(!loaded||!a)return;
 const p=placed(a,[scene.pieces.length*12-a.bounds.min[0],-a.bounds.min[1],-a.bounds.min[2]]);
 selected=p.id;setScene({...scene,pieces:[...scene.pieces,p]});if(scene.pieces.length===1)table.fit();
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
 const q=field('search').value.trim().toLowerCase(),only=field('favorites').checked,root=by('assets');root.replaceChildren();
 for(const a of assets.values()){
  if(!a.name.toLowerCase().includes(q)||only&&!scene.favoriteHashes.includes(a.hash))continue;
  const card=document.createElement('article');card.className='asset';const canvas=document.createElement('canvas');canvas.width=208;canvas.height=105;canvas.setAttribute('aria-label','Mesh preview');thumbnail(a,canvas);
  const title=document.createElement('b');title.textContent=a.name;
  const meta=document.createElement('small');meta.textContent=a.bounds.min.map((v,i)=>(a.bounds.max[i]-v).toFixed(1)).join(' × ')+' mm';
  const meta2=document.createElement('small');meta2.textContent=(a.byteLength/1048576).toFixed(2)+' MiB · '+a.triangles.toLocaleString()+' triangles';
  const actions=document.createElement('div');actions.className='acts';const fav=scene.favoriteHashes.includes(a.hash);
  const f=button(fav?'★':'☆',()=>setScene({...scene,favoriteHashes:fav?scene.favoriteHashes.filter(x=>x!==a.hash):[...scene.favoriteHashes,a.hash]}));f.setAttribute('aria-label',fav?'Remove favorite':'Favorite model');
  const place=button('Place on Table',()=>add(a.hash));place.disabled=!loaded;actions.append(f,place);
  card.draggable=true;card.ondragstart=e=>{e.dataTransfer?.setData('application/x-ifs-asset',a.hash);};card.append(canvas,title,meta,meta2);if(a.creator){const creator=document.createElement('small');creator.textContent=a.creator;if(a.sourceUrl)creator.title=a.sourceUrl;card.append(creator);}card.append(actions);root.append(card);
 }
 if(!root.childElementCount){const p=document.createElement('p');p.textContent=assets.size?'No matching pieces.':'Imported models will appear here.';root.append(p);}
}
function modes(){
 const kind=select('kind').value;
 const a=currentAsset(),dense=Boolean(a&&a.triangles>STUDIO_SOLID_FACES);
 by('dense-hint').hidden=!dense;
 if(dense&&a)by('dense-hint').textContent='Dense cut/crop uses the original STL coordinates. Source Z: '+a.bounds.min[2].toFixed(3)+' to '+a.bounds.max[2].toFixed(3)+' mm. Table placement will stay put.';
 by('height-label').textContent=dense?'Source cut height (mm)':'Cut height (mm)';
 btn('export').textContent=result?.dense?'Download working STL':'Download STL';
 by('plane').hidden=!['cut','crop','flatten'].includes(kind);
 const p=selectedPiece(),z=field('height').valueAsNumber;
 table.guide(p&&!by('plane').hidden&&Number.isFinite(z)?(dense?p.position[2]+z*p.scale:z):null);
 by('side').hidden=kind!=='cut';by('top').hidden=kind!=='crop';by('other-label').hidden=kind!=='join';
 btn('preview').textContent=kind==='export'?'Check selected STL':'Preview edit';
}
function render(){
 const piece=selectedPiece(),a=currentAsset();by('selection').textContent=a?.name??'Select a piece on the table.';
 by<HTMLFieldSetElement>('pose').disabled=!piece;
 by<HTMLFieldSetElement>('tools').disabled=!piece||Boolean(active);
 btn('undo').disabled=!history.canUndo;btn('redo').disabled=!history.canRedo;
 btn('preview').disabled=false;
 if(piece){xyz.forEach((v,i)=>field(v).value=String(piece.position[i]));field('angle').value=String(piece.rotation);field('scale').value=String(piece.scale);}
 btn('mirror').setAttribute('aria-pressed',String(Boolean(piece?.mirror)));
 const old=select('other').value;
 select('other').replaceChildren(...scene.pieces.filter(p=>p.id!==selected).map(p=>new Option(assets.get(p.hash)?.name??'Piece',p.id)));
 if(Array.from(select('other').options).some(o=>o.value===old))select('other').value=old;
 const root=by('pieces');
 root.replaceChildren(...scene.pieces.map((p,i)=>{const b=button(i+1+'. '+(assets.get(p.hash)?.name??'Missing original'),()=>pick(p.id));b.setAttribute('aria-pressed',String(p.id===selected));return b;}));
 by('count').textContent=scene.pieces.length+' '+(scene.pieces.length===1?'piece':'pieces');
 table.render(scene.pieces.flatMap(p=>{const data=assets.get(p.hash);return data?[{...p,positions:data.preview}]:[];}),selected);
 by('cancel').hidden=!active;
 by('result').hidden=!result;by('result-image').hidden=!result;
 btn('apply').hidden=result?.kind==='export';
 if(result)thumbnail(result.asset,by<HTMLCanvasElement>('result-image'));
 modes();
}
function friendly(e:unknown){
 const m=e instanceof Error?e.message:String(e);const lower=m.toLowerCase();
 if(/limit|too (large|many)|memory|budget/.test(lower))return 'This edit exceeds the tested size limit. Try a smaller section or keep the mesh as a reference.';
 if(/already consistent/.test(lower))return 'Face winding is already consistent. No changes needed.';
 if(/repair.*(unsupported|not)|not.*repair/i.test(m))return 'This problem is beyond face winding repair. Repair a copy in your slicer, then import it again.';
 if(/one connected shell|loose pieces/.test(lower))return 'This file contains several unconnected shells. Separate the pieces in your slicer and import the part you want to edit.';
 if(/kernel changed|changed a source vertex|retained face/.test(lower))return 'The geometry engine could not preserve detail outside the edit. Try a different cut or leave this file as a reference.';
 if(/overlap|disjoint|touch/.test(lower))return 'The pieces need to overlap as solids, not just touch. Move one slightly into the other and try again.';
 if(/plane|cut height|range|crop/.test(lower))return 'The tool could not verify this cut. Move the cut height inside the piece, away from an existing flat face, and try again.';
 if(/manifold|solid|edge|winding|facet|seam|degenerate/.test(lower))return 'The tool could not verify a closed solid. Try a different cut or check the source mesh in your slicer.';
 if(/build plate|a1|footprint|z=0/.test(lower))return 'The output did not pass the build-plate check. Seat it on the bed or make the scene smaller.';
 return 'The operation could not be verified. Try one piece or a different cut.';
}
async function preview(){
 const piece=selectedPiece();if(!piece||active||applying)return;
 const kind=select('kind').value as Kind;
 const p2=scene.pieces.find(p=>p.id===select('other').value);
 if(kind==='join'&&!p2){status('Place a second piece on the table, then choose it to join. Your model is unchanged.',true);return;}
 const src=kind==='join'?[piece,p2!]:[piece];const z=field('height').valueAsNumber,maxZ=field('max-z').valueAsNumber;
 if((['cut','crop','flatten'].includes(kind)&&!Number.isFinite(z))||(kind==='crop'&&(!Number.isFinite(maxZ)||z>=maxZ))){status('Enter valid cut heights first. Your model is unchanged.',true);return;}
 const stamp=revision,controller=new AbortController();active=controller;result=undefined;render();
 status('Working on the original geometry. You can cancel or keep using the table.');
 try{
   const info=src.map(p=>assets.get(p.hash));
   if(info.some(a=>!a)||!storage)throw Error('Missing original');
   const dense=info.reduce((n,a)=>n+(a?.triangles??0),0)>STUDIO_SOLID_FACES;
   let bytes:Blob|ArrayBuffer,expectedDenseHash:string|undefined;
   if(dense){
     if(src.length!==1||!(kind==='cut'||kind==='crop')){
       status('This model exceeds the size limit for that tool. Try Cut here or Keep between two planes for a dense working copy. Your model is unchanged.',true);return;
     }
     const blob=await storage.getSourceBlob(piece.hash);
     if(!blob)throw Error('Missing original');
     if(active!==controller||revision!==stamp)return;
     const {runDense}=await import('./denseRun');
     if(active!==controller||revision!==stamp)return;
     const op=kind==='cut'?{kind:'cut' as const,z,keep:select('keep').value as 'above'|'below'}:{kind:'crop' as const,z,maxZ};
     const sliced=await runDense(new File([blob],info[0]!.name),op,controller.signal,(message,pct)=>{
       if(active===controller&&revision===stamp)status('Dense cut on original bytes: '+message+' ('+Math.round(100*pct)+'%). You can cancel.');
     });
     if(sliced.sourceSha256!==piece.hash)throw Error('Local source checksum mismatch.');
     bytes=sliced.file;expectedDenseHash=sliced.sha256;
   }else{
     const parts=await Promise.all(src.map(async p=>{const a=await storage!.getAsset(p.hash);if(!a)throw Error('Missing original');return {...p,bytes:a.bytes};}));
     if(active!==controller||revision!==stamp)return;
     bytes=await runGeometry({kind,parts,z,maxZ,keep:select('keep').value as 'above'|'below'},controller.signal);
   }
   if(active!==controller||revision!==stamp)return;
   const source=assets.get(piece.hash)!.name.replace(/\.stl$/i,'');
   const processed=await inspectAsset(new File([bytes],source+'-'+kind+'.stl'),undefined,controller.signal);
   if(expectedDenseHash&&processed.hash!==expectedDenseHash)throw Error('Dense output checksum mismatch.');
   const edited={...processed,edit:{kind,parents:src.map(p=>p.hash),recipe:JSON.stringify({kind,frame:dense?'source':'world',z,keep:select('keep').value,maxZ,transforms:src.map(({hash,position,rotation,scale,mirror})=>({hash,position,rotation,scale,mirror}))})}};
   if(active!==controller||revision!==stamp)return;
   result={asset:edited,revision:stamp,sourceIds:src.map(p=>p.id),kind,dense};
   const onBed=Math.abs(edited.bounds.min[2])<.001;
   status('Preview ready. You haven’t changed the table.\n'+edited.triangles.toLocaleString()+' triangles · '+(dense?'dense working copy in source coordinates. Position and inspect it in your slicer before printing.':(onBed?'seated at Z = 0':'not seated at Z = 0')+'. Check scale and supports in your slicer.'));
 }catch(e){if(active===controller&&revision===stamp&&!controller.signal.aborted){console.warn('Edit refused',e);status(friendly(e)+' Your models are unchanged.',true);}}
 finally{if(active===controller){active=undefined;render();if(result)by('result').scrollIntoView({block:'nearest',behavior:'instant'});}}
}
function fitToA1(a:AssetData){return Math.abs(a.bounds.min[2])<.001&&a.bounds.min.every((n,i)=>a.bounds.max[i]-n<=256);}
async function apply(){
 const output=result;if(!output||output.revision!==revision||!storage||output.kind==='export'||applying)return;
 applying=true;const workspace=document.querySelector('main')!;workspace.inert=true;btn('apply').disabled=true;
 status('Saving the working copy and updating the table…');
 try{
   await storage.putAsset(output.asset);
   assets.set(output.asset.hash,shelf(output.asset));
   if(result!==output||revision!==output.revision){renderShelf();status('Working copy saved to the Shelf. The table is unchanged.');return;}
   const prior=scene.pieces.find(p=>p.id===output.sourceIds[0]);
   const replacement=output.dense&&prior?{...prior,id:crypto.randomUUID(),hash:output.asset.hash}:placed(output.asset);selected=replacement.id;
   const pieces=scene.pieces.flatMap(p=>p.id===output.sourceIds[0]?[replacement]:output.sourceIds.includes(p.id)?[]:[p]);
   setScene({...scene,pieces});renderShelf();status('Replaced on Table. Undo brings back the previous placement. The originals are still on the Shelf.');
 }catch{status('Could not save this result. The table and originals are unchanged.',true);}
 finally{applying=false;workspace.inert=false;btn('apply').disabled=false;}
}
function download(){
 const out=result;if(!out||out.revision!==revision||applying)return;
 if(!out.dense&&!fitToA1(out.asset)){status('Not exported: the mesh must sit at Z = 0 and fit within 256 mm on every axis. Your originals are unchanged.',true);return;}
 const url=URL.createObjectURL(new Blob([out.asset.bytes],{type:'model/stl'}));const a=document.createElement('a');a.href=url;a.download=out.asset.name;a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);
 status(out.dense?'Choose where to save the working STL. It uses the original file coordinates, not the Table pose. Check it in your slicer.':'Choose where to save the STL. Digital checks are not a print test. Review supports and orientation in your slicer.');
}
field('stl').onchange=async()=>{
 const files=Array.from(field('stl').files??[]);field('stl').value='';if(!loaded||importAbort||!storage||!files.length)return;
 const controller=new AbortController();importAbort=controller;by('progress').hidden=false;btn('cancel-import').hidden=false;
 let imported=0;
 try{for(const selectedFile of files){
   if(controller.signal.aborted)break;
   const inputs: (CatalogPart | {file:File;hash?:undefined;creator?:undefined;sourceUrl?:undefined})[]=selectedFile.name.toLowerCase().endsWith('.iron.bin')?await catalogParts(selectedFile):[{file:selectedFile}];
   for(const input of inputs){
     if(controller.signal.aborted)break;
     const file=input.file;
     status('Reading '+file.name+'…');
     const a=await inspectAsset(file,p=>{by<HTMLProgressElement>('progress').value=p;},controller.signal);
     if(controller.signal.aborted)break;
     if(input.hash&&a.hash!==input.hash)throw Error('The collection checksum did not match for '+file.name+'.');
     if(!assets.has(a.hash)){const annotated={...a,creator:input.creator,sourceUrl:input.sourceUrl};await storage.putAsset(annotated);assets.set(a.hash,shelf(annotated));imported++;}
   }
 }
 status(controller.signal.aborted?'Import cancelled. Models already saved remain on the Shelf. Your table is unchanged.':imported?imported+' new model'+(imported===1?'':'s')+' on the Shelf.':'Already on the Shelf.');
 }catch(e){if(controller.signal.aborted)status('Import cancelled. Models already saved remain on the Shelf. Your table is unchanged.');else status((e instanceof Error?e.message:'Could not read the STL.')+' The table is unchanged.',true);}
 finally{importAbort=undefined;by('progress').hidden=true;btn('cancel-import').hidden=true;if(imported)renderShelf();}
};
btn('cancel-import').onclick=()=>importAbort?.abort();
field('search').oninput=renderShelf;field('favorites').onchange=renderShelf;
by('table').ondragover=e=>e.preventDefault();by('table').ondrop=e=>{e.preventDefault();const hash=e.dataTransfer?.getData('application/x-ifs-asset');if(hash)add(hash);};
xyz.forEach((v,i)=>{field(v).onchange=()=>{const p=selectedPiece();if(!p)return;const pos=[...p.position] as Piece['position'];pos[i]=field(v).valueAsNumber;pose(p.id,{position:pos});};});
for(const id of [...xyz,'angle','scale'])field(id).oninput=()=>{if(applying)return;if(active||result){invalidate();by('result').hidden=true;by('result-image').hidden=true;btn('cancel').hidden=true;by<HTMLFieldSetElement>('tools').disabled=false;}btn('preview').disabled=!['x','y','z','angle','scale'].every(k=>Number.isFinite(field(k).valueAsNumber))||field('scale').valueAsNumber<0.01||field('scale').valueAsNumber>100;};
for(const [id,key] of [['angle','rotation'],['scale','scale']] as const)field(id).onchange=()=>{const p=selectedPiece();if(p)pose(p.id,{[key]:field(id).valueAsNumber});};
btn('turn').onclick=()=>{const p=selectedPiece();if(p)pose(p.id,{rotation:(p.rotation+15)%360});};
btn('mirror').onclick=()=>{const p=selectedPiece();if(p)pose(p.id,{mirror:!p.mirror});};
btn('snap').onclick=()=>{const p=selectedPiece();if(p)pose(p.id,{position:[Math.round(p.position[0]/10)*10,Math.round(p.position[1]/10)*10,p.position[2]]});};
btn('duplicate').onclick=()=>{const p=selectedPiece();if(p){const q:Piece={...p,id:crypto.randomUUID(),position:[p.position[0]+12,p.position[1]+12,p.position[2]]};selected=q.id;setScene({...scene,pieces:[...scene.pieces,q]});}};
btn('remove').onclick=()=>{if(selected)setScene({...scene,pieces:scene.pieces.filter(p=>p.id!==selected)});};
btn('undo').onclick=()=>{const prev=history.undo();if(prev){setScene(prev,false);renderShelf();status('Undone.');}};
btn('redo').onclick=()=>{const next=history.redo();if(next){setScene(next,false);renderShelf();status('Redone.');}};
btn('fit').onclick=()=>table.fit();
select('kind').onchange=()=>{invalidate();render();};
for(const id of ['height','max-z','keep','other'])by(id).addEventListener(['height','max-z'].includes(id)?'input':'change',()=>{invalidate();render();});
btn('preview').onclick=()=>void preview();btn('apply').onclick=()=>void apply();btn('export').onclick=download;
btn('dismiss').onclick=()=>{if(applying)return;invalidate();render();status('Preview closed. Your models are unchanged.');};
btn('cancel').onclick=()=>{invalidate();render();status('Edit cancelled. Your models are unchanged.');};
window.addEventListener('beforeunload',e=>{if(pendingSaves||applying){e.preventDefault();e.returnValue='';}});
field('stl').disabled=true;renderShelf();render();
openStore().then(async s=>{
 storage=s;
 const [old,items]=await Promise.all([s.loadScene(),s.getShelf()]);for(const a of items)assets.set(a.hash,a);
 if(old)scene=old;history=createHistory(scene);loaded=true;field('stl').disabled=false;by('save').textContent='Local workspace';renderShelf();render();if(old?.pieces.length)table.fit();
}).catch(e=>{console.warn('Workspace unavailable',e);by('save').textContent='Local storage unavailable';status('Cannot open the local workspace. This preview will not edit or save until local storage works.',true);});
