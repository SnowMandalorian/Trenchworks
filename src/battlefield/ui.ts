import {duplicate,inventory,ironFrontier,printLine} from './frontier'
import {assembly,paintScene} from './assembly'
import {initialTile,SHAPES,type Shape} from '../geometry/profile'
import {parseProject,MAX_PROJECT_BYTES} from '../editor/projectFile'
import {edgeSignature,tileFor,seamReport,gridSize,loadBoard,saveBoard,maxBytes,type Board} from './model'
const el=<T extends HTMLElement>(id:string)=>document.getElementById(id) as T
let board:Board={sources:SHAPES.map((shape,i)=>({key:'default-'+i,label:shape,project:{tile:{...initialTile,shape:shape as Shape,props:[]},assets:[]}})),cards:[]}
let selected=-1
const palette=el<HTMLSelectElement>('palette'),grid=el('grid')
function refreshPalette(){palette.replaceChildren(...board.sources.map(s=>new Option(s.label,s.key)))}
const glyphs=['■','╵','╶','└','╷','│','┌','├','╴','┘','─','┴','┐','┤','┬','┼']
let ctrl:AbortController|undefined,dispose:(()=>void)|undefined,dirty=false
function invalidate(){ctrl?.abort();ctrl=undefined;dispose?.();dispose=undefined;el('meshstatus').textContent='';dirty=true}
function draw(){
  grid.replaceChildren()
  for(let i=0;i<gridSize**2;i++){
    const col=i%8,row=Math.floor(i/8),c=board.cards.find(c=>c.col===col&&c.row===row),button=document.createElement('button')
    let label='empty';button.textContent='·'
    if(c){
      const t=tileFor(board,c)
      label=board.sources.find(s=>s.key===c.key)!.label
      const bits=(['N','E','S','W'] as const).reduce((n,s,k)=>n+(edgeSignature(t,s).openings.length?1<<k:0),0)
      button.textContent=glyphs[bits];button.className='filled'
    }
    button.setAttribute('aria-label',`Column ${col+1}, row ${row+1}: ${label}`);button.title=button.getAttribute('aria-label')!
    button.setAttribute('aria-pressed',String(selected===i))
    button.onclick=()=>{selected=i;if(!c&&palette.value){invalidate();board.cards.push({col,row,key:palette.value,turn:0})};draw();(grid.children[i] as HTMLButtonElement).focus()}
    grid.append(button)
  }
  el('report').textContent=seamReport(board)
  el('inventory').replaceChildren(...inventory(board).map(g=>{const li=document.createElement('li');li.textContent=printLine(board,g);return li}))
  el<HTMLButtonElement>('duplicate').disabled=board.cards.length===64||!board.cards.some(c=>c.col+8*c.row===selected)
  el<HTMLButtonElement>('rotate').disabled=el<HTMLButtonElement>('remove').disabled=!board.cards.some(c=>c.col+c.row*8===selected)
}
el('rotate').onclick=()=>{const c=board.cards.find(c=>c.col+8*c.row===selected);if(c){invalidate();c.turn=(c.turn+1)%4};draw()}
el('remove').onclick=()=>{invalidate();board.cards=board.cards.filter(c=>c.col+8*c.row!==selected);selected=-1;draw()}
el('save').onclick=()=>{try{const data=saveBoard(board),url=URL.createObjectURL(new Blob([data],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='miniature-board.trenchworks-board.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}catch(e){el('message').textContent=String(e)}}
for(const id of ['tile','open'])el<HTMLInputElement>(id).onchange=async e=>{
  const input=e.currentTarget as HTMLInputElement,file=input.files?.[0]
  if(!file)return
  try{
    if(file.size>(id==='tile'?MAX_PROJECT_BYTES:maxBytes))throw Error('File too large')
    const text=await file.text()
    if(id==='open'){const incoming=loadBoard(text);invalidate();board=incoming;selected=-1;refreshPalette()}
    else{
      if(board.sources.length>=64)throw Error('Board library limit: 64 sources')
      const project=parseProject(text),key=crypto.randomUUID(),next={...board,sources:[...board.sources,{key,label:file.name.slice(0,100),project}]}
      saveBoard(next);board=next;refreshPalette();palette.value=key
    }
    draw();el('message').textContent=id==='open'?'Board opened.':'Project copied to board library.'
  }catch(e){el('message').textContent=String(e)}finally{input.value=''}
}
el('example').onclick=()=>{if(dirty&&board.cards.length&&!confirm('Replace the current board with Iron Frontier? Save it first to keep changes.'))return;invalidate();board=ironFrontier();selected=-1;refreshPalette();draw();el('message').textContent='Iron Frontier · six scenic tiles.'}
el('duplicate').onclick=()=>{const c=board.cards.find(c=>c.col+8*c.row===selected);if(!c)return;const copy=duplicate(board,c);if(copy){invalidate();selected=copy.col+8*copy.row;draw()}}
for(const name of ['view3d','export3d'])el(name).onclick=async()=>{
 ctrl?.abort();const mine=new AbortController();ctrl=mine
 try{
  const {meshes,zip}=await assembly(board,mine.signal,name==='export3d',m=>{if(ctrl===mine)el('meshstatus').textContent=m})
  if(ctrl!==mine)return
  if(zip){const url=URL.createObjectURL(new Blob([new Uint8Array(zip)],{type:'application/zip'})),a=document.createElement('a');a.href=url;a.download='Trenchworks-board-stls.zip';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);el('meshstatus').textContent='Sorted tile STLs downloaded with print counts.'}
  else{dispose?.();dispose=paintScene(el('scene'),board,meshes);el('meshstatus').textContent='Rendered '+board.cards.length+' actual tile meshes.'}
 }catch(e){if(ctrl===mine)el('meshstatus').textContent='Could not finish: '+String(e)}
}
refreshPalette();draw()
