import {dimensions,referenceInfo,references,type Reference} from './referenceData'
import {isReference,referenceAsset} from './references'
import type {SavedScene} from './storage'
import {width,height,raster} from './shelfRaster'
import './referenceTray.css'

const mime='application/x-ifs-reference'
export function referenceDrop(e:DragEvent) {
  const hash=e.dataTransfer?.getData(mime)
  return hash && isReference(hash)?hash:undefined
}
type Piece=SavedScene['pieces'][number]
interface Host {
  host:HTMLElement
  add:(hash:string)=>void
  refresh:()=>void
  lock:(id:string,locked:boolean)=>void
}
function button(label:string,fn:()=>void){
  const b=document.createElement('button')
  b.type='button'
  b.textContent=label
  b.onclick=fn
  return b
}
export function mountReferenceTray({host,add,refresh,lock}:Host) {
  const root=document.createElement('section')
  root.className='reference-tray'
  root.setAttribute('aria-label','Scale references')
  const panel=document.createElement('div')
  panel.hidden=true
  const grid=document.createElement('div')
  grid.className='reference-grid'
  const bar=document.createElement('div')
  bar.className='reference-bar'
  const info=document.createElement('div')
  info.className='reference-info'
  const notes=document.createElement('div')
  notes.className='reference-notes'
  const help=document.createElement('p')
  help.textContent='Drag or click to place · Proxies never print'
  let selected:Piece|undefined
  let visible=true,footprints=true,ready=false
  const toggle=button('Scale references',()=>{
    panel.hidden=!panel.hidden
    toggle.setAttribute('aria-expanded',String(!panel.hidden))
    if(!panel.hidden && !grid.children.length)populate()
  })
  toggle.setAttribute('aria-expanded','false')
  const show=button('Hide all',()=>{
    visible=!visible
    show.textContent=visible?'Hide all':'Show all'
    refresh()
  })
  const outline=button('Footprints',()=>{
    footprints=!footprints
    outline.setAttribute('aria-pressed',String(footprints))
    refresh()
  })
  outline.setAttribute('aria-pressed','true')
  const pin=button('Lock',()=>{if(selected)lock(selected.id,!selected.locked)})
  function describe(r?:Reference){
    notes.textContent=r?
      r.name+' · '+dimensions(r)+' · '+r.note+' Estimate: '+r.confidence+
      ' confidence. Allow extra room for protrusions.':'Base footprints are official. Heights and hull sizes are estimates. Hover for details.'
    if(r)notes.title=r.sources.join('\n')
    else notes.removeAttribute('title')
  }
  function populate(){
    for(const r of references){
      const b=button(r.name,()=>{
        if(!ready)return
        visible=true;show.textContent='Hide all'
        add(r.hash)
      })
      b.disabled=!ready
      b.draggable=true
      b.dataset.reference=r.hash
      b.ondragstart=e=>{
        if(!e.dataTransfer||!ready){e.preventDefault();return}
        e.dataTransfer.setData(mime,r.hash)
        e.dataTransfer.effectAllowed='copy'
        // Keep the drag source mounted, but uncover the whole receiving table.
        root.classList.add('reference-dragging')
        visible=true;show.textContent='Hide all'
        refresh()
      }
      b.ondragend=()=>root.classList.remove('reference-dragging')
      b.onmouseenter=b.onfocus=()=>describe(r)
      b.title=dimensions(r)+' · '+r.note
      const size=document.createElement('small')
      size.textContent=dimensions(r)
      const preview=document.createElement('canvas')
      preview.width=width;preview.height=height
      b.prepend(preview);b.append(size)
      grid.append(b)
      // Render only cards scrolled into view; one cached thumbnail per guide.
      observer.observe(preview)
    }
  }
  const observer=new IntersectionObserver(entries=>{
    for(const entry of entries)if(entry.isIntersecting){
      const canvas=entry.target as HTMLCanvasElement
      const asset=referenceAsset(canvas.parentElement!.dataset.reference!)
      if(asset)canvas.getContext('2d')?.putImageData(new ImageData(raster(asset),width,height),0,0)
      observer.unobserve(canvas)
    }
  })
  root.onkeydown=e=>{
    if(e.key==='Escape'&&!panel.hidden){e.stopPropagation();toggle.click();toggle.focus()}
  }
  bar.append(toggle,info,pin)
  const controls=document.createElement('div')
  controls.className='reference-bar'
  controls.append(show,outline)
  panel.append(help,controls,grid,notes)
  root.append(panel,bar)
  host.append(root)
  return {
    get visible(){return visible},
    get footprints(){return footprints},
    render(piece:Piece|undefined,enabled:boolean){
      const r=piece&&referenceInfo(piece.hash)
      selected=r?piece:undefined
      info.hidden=pin.hidden=!r
      pin.textContent=selected?.locked?'Unlock':'Lock'
      pin.disabled=!enabled
      info.textContent=r?r.name+' · '+dimensions(r):''
      describe(r)
      if(enabled!==ready){
        ready=enabled
        for(const b of grid.querySelectorAll('button'))b.disabled=!ready
      }
    }
  }
}
