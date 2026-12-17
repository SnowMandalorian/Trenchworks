import {referenceAsset,isReference} from './references'
import { sha256 } from '@noble/hashes/sha256'
import { bytesToHex } from '@noble/hashes/utils'
import { layoutKey, type LocalProject, type SavedScene, type ShelfAsset, type openStore } from './storage'
import {width, height} from './shelfRaster'
import './projectShelf.css'

type Store = Pick<Awaited<ReturnType<typeof openStore>>, 'saveProject'|'readProject'|'listProjects'|'getSourceBlob'|'getPreview'>
type Host = {
  store: Store
  assets: ReadonlyMap<string, ShelfAsset>
  scene: () => SavedScene
  revision: () => number
  onSave?: () => void
  sourceChanged?: (hash:string)=>boolean
  ready: () => boolean
  activate: (next: SavedScene) => boolean | Promise<boolean>
  status: (text: string, error?: boolean) => void
}
type Pieces = SavedScene['pieces']

function element<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, cls?: string) {
  const result = document.createElement(tag)
  if (text !== undefined) result.textContent = text
  if (cls) result.className = cls
  return result
}

function button(text: string, click: () => void, cls?: string) {
  const el = element('button', text, cls)
  el.type = 'button'
  el.onclick = click
  return el
}

const count = (pieces: Pieces) => pieces.length + (pieces.length === 1 ? ' piece' : ' pieces')
const when = new Intl.DateTimeFormat(undefined, {dateStyle: 'medium', timeStyle: 'medium'})

// A plan of transformed footprints, explicitly not a render of the print mesh.
// Calculate it only for visible cards, from full bounds & the saved transform.
function plan(pieces: Pieces, assets: Host['assets']) {
  const canvas = element('canvas')
  canvas.width = width
  canvas.height = height
  canvas.dataset.view='plan'
  canvas.setAttribute('aria-label', 'Top view of piece footprints, not the print mesh')
  const c = canvas.getContext('2d')
  if (!c) return canvas
  const {width:w, height:h} = canvas
  c.fillStyle = '#1a1d1b'
  c.fillRect(0,0,w,h)
  c.strokeStyle = '#313830'
  c.beginPath()
  for (let x=0;x<w;x+=20) {c.moveTo(x,0); c.lineTo(x,h)}
  for (let y=0;y<h;y+=20) {c.moveTo(0,y); c.lineTo(w,y)}
  c.stroke()
  let minX=Infinity, minY=Infinity, maxX=-Infinity, maxY=-Infinity
  const outlines = pieces.flatMap(p => {
    const box = (referenceAsset(p.hash)??assets.get(p.hash))?.bounds
    if (!box) return []
    const a = p.rotation * (Math.PI / 180)
    const cos = Math.cos(a), sin = Math.sin(a)
    const contour = [[0,0],[1,0],[1,1],[0,1]].map(([u,v]) => {
      const x = (u ? box.max[0] : box.min[0]) * (p.mirror ? -p.scale : p.scale)
      const y = (v ? box.max[1] : box.min[1]) * p.scale
      const X = p.position[0] + x*cos - y*sin, Y = p.position[1] + x*sin + y*cos
      minX=Math.min(minX,X); maxX=Math.max(maxX,X)
      minY=Math.min(minY,Y); maxY=Math.max(maxY,Y)
      return [X,Y]
    })
    return [{z:p.position[2] + p.scale*box.min[2], contour}]
  })
  const size = Math.min((w-42)/Math.max(.001,maxX-minX),(h-32)/Math.max(.001,maxY-minY))
  c.lineWidth=2
  c.strokeStyle='#e9c891'
  for (const line of outlines.sort((a,b)=>a.z-b.z)) {
    c.beginPath()
    for (const [x,y] of line.contour) c.lineTo(w/2+(x-(maxX+minX)/2)*size,h/2-(y-(maxY+minY)/2)*size)
    c.closePath()
    c.fillStyle='rgba(225,180,105,.21)'
    c.fill()
    c.stroke()
  }
  return canvas
}

// One progressive render at a time, only while Projects is open. Use the
// Shelf’s display-only worker and an independent buffer; never transfer a
// shared sample, allocate per-instance geometry or read the original STLs.
function sceneSample(pieces: Pieces, assets: Host['assets'], previews: ReadonlyMap<string,Float32Array>) {
  const limit = 120_000
  if (!pieces.length || pieces.length>limit) return
  const items = pieces.map(piece=>{
    const asset=referenceAsset(piece.hash)??assets.get(piece.hash)
    return {piece,asset,preview:previews.get(piece.hash)??asset?.preview}
  })
  if (items.some(item=>!item.asset || !item.preview?.length)) return
  const total=items.reduce((n,item)=>n+item.preview!.length/9,0)
  const preview=new Float32Array(9*Math.min(total,limit))
  const min=[Infinity,Infinity,Infinity], max=[-Infinity,-Infinity,-Infinity]
  let offset=0
  for (const {piece:p,asset,preview:renderSample} of items) {
    const {bounds}=asset!, sample=renderSample!
    const angle=p.rotation*(Math.PI/180), c=Math.cos(angle), s=Math.sin(angle)
    const sx=p.mirror?-p.scale:p.scale
    for(const u of [bounds.min[0],bounds.max[0]]) for (const v of [bounds.min[1],bounds.max[1]]) {
      const x=p.position[0]+sx*u*c-p.scale*v*s, y=p.position[1]+sx*u*s+p.scale*v*c
      min[0]=Math.min(min[0],x); max[0]=Math.max(max[0],x)
      min[1]=Math.min(min[1],y); max[1]=Math.max(max[1],y)
    }
    min[2]=Math.min(min[2],p.position[2]+bounds.min[2]*p.scale)
    max[2]=Math.max(max[2],p.position[2]+bounds.max[2]*p.scale)
    const n=sample.length/9
    const take=total<=limit?n:1+Math.floor((limit-pieces.length)*n/total)
    const count=Math.min(n,take)
    for(let t=0;t<count;t++) {
      const face=9*Math.floor((t+.5)*n/count)
      for(let v=face;v<face+9;v+=3) {
        const x=sample[v]*sx,y=sample[v+1]*p.scale
        preview[offset++]=p.position[0]+x*c-y*s
        preview[offset++]=p.position[1]+x*s+y*c
        preview[offset++]=p.position[2]+sample[v+2]*p.scale
      }
    }
  }
  if(!offset || !min.every(Number.isFinite) || !max.every(Number.isFinite)) return
  return {bounds:{min,max},preview:preview.subarray(0,offset)}
}

function layoutImages(assets: Host['assets'],getPreview: Store['getPreview']) {
  const queue=new Map<HTMLCanvasElement,LocalProject>()
  const cache=new Map<string,ImageData>()
  let worker: Worker | undefined, frame=0, timer=0
  let loading=false,generation=0
  const coldBudget=16*1024*1024
  async function coldSamples(row: LocalProject,current: ()=>boolean) {
    const previews=new Map<string,Float32Array>()
    let bytes=0
    for(const hash of new Set(row.pieces.map(piece=>piece.hash))) {
      if(!current())return
      const asset=referenceAsset(hash)??assets.get(hash)
      if(!asset)return
      if(asset.preview.length)continue
      if(!asset.previewPending)return
      // Read the persisted display sample, never the original geometry.
      const preview=await getPreview(hash)
      bytes+=preview.byteLength
      if(!current() || !preview.length || bytes>coldBudget)return
      previews.set(hash,preview)
    }
    return previews
  }
  function paint(canvas: HTMLCanvasElement,image: ImageData) {
    const c=canvas.getContext('2d')
    if(!c) return
    c.putImageData(image,0,0)
    canvas.dataset.view='sample'
    canvas.setAttribute('aria-label','Shaded sample of placed models, not the print mesh')
  }
  function schedule() {
    if(!frame && !timer && !loading && queue.size) frame=requestAnimationFrame(()=>void next())
  }
  async function next() {
    frame=0
    for(const [canvas,row] of queue) {
      queue.delete(canvas)
      if(!canvas.isConnected) continue
      const cached=cache.get(row.id)
      if(cached) {paint(canvas,cached);continue}
      // Keep the footprint plan if the worker can't start or a sample stalls.
      function fail(){
        clearTimeout(timer);timer=0
        worker?.terminate();worker=undefined
        schedule()
      }
      const run=generation
      loading=true
      const current=()=>run===generation && canvas.isConnected
      let data: ReturnType<typeof sceneSample>
      try {
        const previews=await coldSamples(row,current)
        if(previews && current()) data=sceneSample(row.pieces,assets,previews)
      } catch { /* A missing or invalid display sample keeps the footprint plan. */ }
      if(run!==generation)return
      loading=false
      if(!data || !current())continue
      try {
        worker ??= new Worker(new URL('./shelf.worker.ts',import.meta.url), {type:'module'})
        worker.onerror=worker.onmessageerror=fail
        worker.onmessage=e=>{
          clearTimeout(timer);timer=0
          const image=new ImageData(e.data,width,height)
          if(image.data.some((value,index)=>index%4===3 && value>0)){
            cache.set(row.id,image)
            if(cache.size>12) cache.delete(cache.keys().next().value!)
            if(canvas.isConnected) paint(canvas,image)
          }
          schedule()
        }
        timer=window.setTimeout(fail,6000)
        worker.postMessage(data,[data.preview.buffer])
      } catch {fail()}
      return
    }
  }
  return {
    render(row: LocalProject) {
      const canvas=plan(row.pieces,assets)
      queue.set(canvas,row)
      schedule()
      return canvas
    },
    dispose(){
      generation++;loading=false
      cancelAnimationFrame(frame);frame=0
      clearTimeout(timer);timer=0
      worker?.terminate();worker=undefined
      queue.clear();cache.clear()
    }
  }
}

// Never open using a preview in lieu of a missing or altered original. Check
// one unique original at a time with bounded reads, not a whole-scene buffer.
async function checkOriginals(host: Host, pieces: Pieces, signal: AbortSignal, progress: (text: string)=>void) {
  const hashes = [...new Set(pieces.map(p => p.hash).filter(hash=>!isReference(hash)))]
  for (const [i,hash] of hashes.entries()) {
    signal.throwIfAborted()
    const entry = host.assets.get(hash)
    const source = await host.store.getSourceBlob(hash)
    if (!entry || !source || source.size !== entry.byteLength) throw Error('missing')
    const digest = sha256.create()
    const chunk = 1024*1024
    let last = -Infinity
    for (let start=0; start<source.size; start+=chunk) {
      signal.throwIfAborted()
      if (performance.now()-last>100) {
        last = performance.now()
        progress('Checking original '+(i+1)+' of '+hashes.length+' · '+Math.floor(100*start/source.size)+'%')
      }
      const bytes = new Uint8Array(await source.slice(start,start+chunk).arrayBuffer())
      signal.throwIfAborted()
      digest.update(bytes)
    }
    if (bytesToHex(digest.digest()) !== hash) throw Error('checksum')
  }
}

export function mountProjects(host: Host) {
  const dialog = element('dialog')
  dialog.id = 'project-shelf'
  dialog.setAttribute('aria-labelledby','project-heading')
  document.body.append(dialog)
  const title = element('h2','Projects')
  title.id = 'project-heading'
  const subtitle = element('p','Layouts on this device. Each version uses the original STLs on your Shelf.')
  const heading = element('div',undefined,'ps-line')
  const close = button('Close',()=>dialog.close())
  heading.append(title,close)
  const notice = element('output', undefined, 'ps-notice')
  notice.setAttribute('role','status')
  const body = element('div',undefined,'ps-body')
  dialog.append(heading, subtitle, body, notice)

  const images=layoutImages(host.assets,hash=>host.store.getPreview(hash))
  let projects: LocalProject[] = []
  let unreadable = 0
  let active: AbortController | undefined
  let lastName = ''
  let busy = false
  let generation = 0
  function say(text: string, error = false) {
    notice.textContent=text
    notice.dataset.error=String(error)
  }
  function working(value: boolean) {
    busy=value
    close.disabled=value && !active
    close.textContent=value && active ? 'Cancel check' : 'Close'
    body.inert=value
    dialog.setAttribute('aria-busy',String(value))
  }
  function dismiss() {
    if (busy && !active) return
    generation++
    const cancelled=Boolean(active)
    active?.abort()
    active=undefined
    images.dispose()
    dialog.close()
    body.replaceChildren()
    working(false)
    if(cancelled) host.status('Check cancelled. Your table is unchanged.')
  }
  close.onclick=dismiss
  dialog.addEventListener('cancel', e=>{e.preventDefault();dismiss()})

  function showList() {
    const table = host.scene().pieces
    const saveRow = element('div',undefined,'ps-save')
    const input = element('input')
    input.id = 'project-name'
    input.setAttribute('aria-label','Project name')
    input.placeholder='Name this layout'
    input.maxLength=64
    input.value=lastName
    const save = button('Save version',async()=>{
      if (busy || !input.value.trim()) return
      if (!host.ready()) {say('Wait for the current operation to finish first.',true);return}
      working(true)
      const run = generation
      try {
        const row=await host.store.saveProject(input.value,host.scene())
        host.onSave?.()
        if (run!==generation) return
        lastName=row.name
        projects.unshift(row)
        showList()
        say('Saved “'+row.name+'”. Earlier versions are untouched.')
        working(false)
        body.querySelector<HTMLButtonElement>('.ps-card')?.focus()
      } catch {
        say('Could not save this version. Check the name, available space and original files. Your table is unchanged.',true)
      } finally { if (generation===run) working(false) }
    },'gold')
    input.oninput=()=>{save.disabled=!table.length || !input.value.trim()}
    input.onkeydown=e=>{if(e.key==='Enter' && !e.isComposing) {e.preventDefault();save.click()}}
    save.disabled=!table.length || !input.value.trim()
    input.disabled=!table.length
    const group=element('div',undefined,'ps-label')
    group.append(element('strong',count(table)),element('small','on the table'))
    saveRow.append(group,input,save)
    const tools = element('div',undefined,'ps-line')
    const search = element('input')
    search.type='search'
    search.placeholder='Search saved layouts or pieces'
    search.setAttribute('aria-label','Search saved layouts or pieces')
    const clear=button('New table…',()=>review(null))
    clear.disabled=!table.length
    tools.append(search,clear)
    const list=element('div',undefined,'ps-grid')
    const footer=element('div',undefined,'ps-line')
    body.replaceChildren(saveRow,tools,list,footer)
    const versions=new Map<string,number>(), totals=new Map<string,number>()
    for(let i=projects.length-1;i>=0;i--) {
      const row=projects[i]
      if(row.rescue) continue
      const n=(totals.get(row.name)??0)+1
      totals.set(row.name,n)
      versions.set(row.id,n)
    }
    function draw(start=0) {
      const query=search.value.trim().toLocaleLowerCase()
      const filtered=query ? projects.filter(row=>row.name.toLocaleLowerCase().includes(query) ||
        row.pieces.some(p=>(p.label??'').toLocaleLowerCase().includes(query) ||
          ((referenceAsset(p.hash)??host.assets.get(p.hash))?.name??'').toLocaleLowerCase().includes(query))) : projects
      list.replaceChildren()
      footer.replaceChildren()
      if(!filtered.length) {
        list.append(element('p',query?'No matching layouts.':'Save a version to return to this arrangement later.','ps-empty'))
        return
      }
      const pageSize=6
      for(const row of filtered.slice(start,start+pageSize)) {
        const edition=row.rescue?'Automatic backup':'Version '+versions.get(row.id)
        const card=button('',()=>review(row,edition),'ps-card')
        card.append(images.render(row),element('strong',row.name),
          element('small',count(row.pieces)+' · '+edition),
          element('small',when.format(row.created)))
        card.setAttribute('aria-label','Review '+row.name+', '+edition+', '+when.format(row.created))
        list.append(card)
      }
      footer.append(element('small','Display samples · outlines when unavailable'))
      if(filtered.length>pageSize) {
        const back=button('Previous',()=>draw(start-pageSize))
        back.disabled=start===0
        const next=button('Next',()=>draw(start+pageSize))
        next.disabled=start+pageSize>=filtered.length
        footer.append(back,element('span',(start+1)+'–'+Math.min(filtered.length,start+pageSize)+' of '+filtered.length),next)
      }
    }
    search.oninput=()=>draw()
    draw()
    say(unreadable ? unreadable+' unreadable saved versions were left untouched.':'New saves don’t overwrite earlier versions.',unreadable>0)
  }

  function review(row: LocalProject|null, edition='') {
    const target=row?.pieces??[]
    const current=host.scene()
    const rev=host.revision()
    const same=layoutKey(current.pieces,'membership')===layoutKey(target,'membership')
    const checkpoint=current.pieces.length>0 && !same
    const header=element('h3',row?.name??'Start with an empty table?')
    const info=element('p',row ? edition+' · '+count(target)+' · '+when.format(row.created) : 'Only placed pieces will be cleared.')
    const confirmation=element('p',same ? 'This layout is already on the table.' :
        (checkpoint ? 'Your current table will be saved as a backup first. ' : '')+
        'Your Shelf, favorites and saved Tray copy stay unchanged. You can undo the switch.')
    const actions=element('div',undefined,'ps-line')
    const goBack=button('Back',()=>{showList();body.querySelector<HTMLInputElement>('input[type=search]')?.focus()})
    const apply=button(row?'Open this layout':'Start empty',async()=>{
      if(busy || same) return
      const run=generation
      const controller=new AbortController()
      active=controller
      working(true)
      let reason='The saved layout or an original STL is missing or damaged.'
      let next:SavedScene
      try {
        if(row) {
          const fresh=await host.store.readProject(row.id)
          if(layoutKey(fresh.pieces,'stored')!==layoutKey(target,'stored')) throw Error('changed')
          await checkOriginals(host,fresh.pieces,controller.signal,say)
        }
        controller.signal.throwIfAborted()
        const ensureCurrent=()=>{
          if(!host.ready() || rev!==host.revision() || run!==generation) throw Error('stale')
        }
        reason='The table changed during the check. Close Projects and try again.'
        ensureCurrent()
        active=undefined
        working(true)
        if(checkpoint) {
          reason='Couldn’t save a backup of the current table. Check the original files and available storage.'
          say('Saving a backup of your current table…')
          await host.store.saveProject('Before '+(row?'opening a layout':'starting fresh'),current,true)
          host.onSave?.()
        }
        ensureCurrent()
        next={version:1,pieces:target,favoriteHashes:[...current.favoriteHashes]}
      } catch {
        if(run===generation && !controller.signal.aborted) say(reason+' Nothing was replaced.',true)
        return
      } finally {
        if(run===generation) {active=undefined;working(false)}
      }
      if (!await host.activate(next)) {say('The table is busy. Nothing was replaced.',true);return}
      lastName=row?.name??''
      dismiss()
      host.status((row?'Opened “'+row.name+'”.':'Started an empty table.')+
        (checkpoint?' Previous table saved in Projects.':''))
    },'gold')
    apply.disabled=same
    actions.append(goBack,apply)
    body.replaceChildren(header,info)
    if (row) {
      const detail=element('div',undefined,'ps-detail')
      const names=element('ul')
      for(const piece of row.pieces) {
        const asset=referenceAsset(piece.hash)??host.assets.get(piece.hash)
        const item=element('li',piece.label??asset?.name??'Missing original')
        const xyz=piece.position.map(x=>Number(x.toFixed(2))).join(', ')
        item.append(element('small',xyz+' mm · '+Number(piece.rotation.toFixed(2))+'° · '+piece.scale+'×'+(piece.mirror?' · mirrored':'')))
        if(host.sourceChanged?.(piece.hash))item.append(element('small',
          'Source changed since saved; layout uses pinned copy.','ps-source-warning'))
        names.append(item)
      }
      detail.append(images.render(row),names)
      body.append(detail)
    }
    body.append(confirmation,actions)
    say('')
    goBack.focus()
  }

  const entry=button('Projects',async()=>{
    if(dialog.open || busy) return
    if(!host.ready()) {
      host.status('Finish saving, cancel the check, or close the edit preview before opening Projects.')
      return
    }
    const run=++generation
    say('Reading saved layouts…')
    dialog.showModal()
    try {
      const saved=await host.store.listProjects()
      if(generation!==run || !dialog.open) return
      projects=saved.projects
      unreadable=saved.unreadable
      showList()
      const input=body.querySelector<HTMLInputElement>('input:not(:disabled)')
      input?.focus()
      input?.select()
    } catch { if(run===generation) say('Saved layouts could not be read. Nothing was changed.',true) }
  })
  entry.id='projects'
  entry.setAttribute('aria-haspopup','dialog')
  document.getElementById('save')!.before(entry)
}
