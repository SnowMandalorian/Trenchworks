import './shelf.css'
import {matches, shapeOf, shapes} from './shelfFilter'
import {width, height} from './shelfRaster'
import type {ShelfAsset} from './storage'

type Props = {
  projectHashes?: ReadonlySet<string>
  tableHashes?: ReadonlySet<string>
  edit: Edit
  favoriteMany:(hashes:string[],mark:boolean)=>void
  editableCategory:(hash:string)=>string|undefined
  catalogMatch?: (hash:string)=>SourceCatalogMatch|undefined
  getPreview: (hash:string) => Promise<Float32Array>
  assets: ReadonlyMap<string, ShelfAsset>
  favorites: readonly string[]
  canMutate: () => boolean
  place: (hash: string) => void
  toggle: (hash: string) => void
  canRebuild: () => boolean
  rebuild: (hash: string) => void
}


// One proxy in flight; scrolling/search clears stale requests, and the LRU
// holds up to ~8 MiB of RGBA. No WebGL contexts or STL reads per card.
const waiting = new Map<HTMLCanvasElement,ShelfAsset>()
// Reimport may regenerate a proxy under the same immutable source hash.
// Do not retain up to 24 obsolete position arrays just to identify cache hits.
const painted = new Map<string,{ source: WeakRef<Float32Array>; image: ImageData }>()
let worker: Worker | undefined
let busy = false
let observer: IntersectionObserver | undefined

function paint(canvas: HTMLCanvasElement, data: ImageData) {
  canvas.width = width
  canvas.height = height
  canvas.getContext('2d')?.putImageData(data,0,0)
  canvas.dataset.ready = 'true'
}

async function next() {
  while (!busy && waiting.size) {
    const [canvas, a] = waiting.entries().next().value!
    waiting.delete(canvas)
    if (!canvas.isConnected) continue
    const cached = painted.get(a.hash)
    if (cached?.source.deref() === a.preview) {
      painted.delete(a.hash)
      painted.set(a.hash, cached)
      paint(canvas, cached.image)
      continue
    }
    busy = true
    let preview=a.preview
    if (a.previewPending&&!a.preview.length) {
      try {preview=await latest.getPreview(a.hash)} catch { /* corrupt record */ }
      if(!canvas.isConnected || !preview.length){
        if(canvas.isConnected)canvas.replaceWith(element("small","Preview unavailable."))
        busy=false
        continue
      }
    }
    const timeout = window.setTimeout(fail, 6000)
    function fail() {
      window.clearTimeout(timeout)
      worker?.terminate()
      worker = undefined
      canvas.replaceWith(element('small','Preview unavailable.'))
      busy = false
      queueMicrotask(next)
    }
    try {
      worker ??= new Worker(new URL('./shelf.worker.ts',import.meta.url), {type:'module'})
      worker.onerror = worker.onmessageerror = fail
      worker.onmessage = ({data}) => {
        window.clearTimeout(timeout)
        const image = new ImageData(data,width,height)
        if (canvas.isConnected) {
          painted.set(a.hash, { source: new WeakRef(a.preview), image })
          if (painted.size > 24) painted.delete(painted.keys().next().value!)
          paint(canvas,image)
        }
        busy = false
        next()
      }
      // Do not detach the table's shared sample.
      worker.postMessage({preview, bounds: a.bounds})
    } catch { fail() }
  }
}

import {element, inspect, dimensions, type Edit} from './shelfInspector'
import {classifyAsset, relatedAssets, TOYBOX_CATEGORIES} from './toyboxIntelligence'
import {deriveBuildTraits,parseBuildQuery,matchesBuildQuery} from './toyboxSemantic'
import type {SourceCatalogMatch} from './toyboxSourceCatalog'

let latest:Props
let incoming:string[]=[]
export function revealImports(hashes:string[]) {
  if(hashes.length) incoming=Array.from(new Set(hashes))
}

function select(name:string, entries:string[][]) {
  const el=element('select')
  el.setAttribute('aria-label',name)
  el.title=name
  for(const [key,label] of entries)el.add(new Option(label,key))
  return el
}
function button(name:string, run:()=>void, label=name) {
  const b=element('button',label)
  b.setAttribute('aria-label',name)
  b.title=name
  b.onclick=e=>{e.stopPropagation();run()}
  return b
}
const cached=new WeakMap<ShelfAsset,{meta:ShelfAsset['toybox'];catalogKey:string;value:ReturnType<typeof classifyAsset>}>()
function info(a:ShelfAsset) {
  const entry=cached.get(a), linked=latest.catalogMatch?.(a.hash)
  const catalogKey=linked?JSON.stringify(linked):''
  if(entry&&entry.meta===a.toybox&&entry.catalogKey===catalogKey)return entry.value
  const value=classifyAsset(withCatalog(a))
  cached.set(a,{meta:a.toybox,catalogKey,value})
  return value
}
const largest=(a:ShelfAsset)=>Math.max(...dimensions(a))
const byName=new Intl.Collator(undefined,{numeric:true,sensitivity:'base'})
const recent=(a:ShelfAsset)=>a.toybox?.importedAt??0
const used=(a:ShelfAsset)=>a.toybox?.lastUsedAt??0
const display=(a:ShelfAsset)=>a.catalog?.title||latest.catalogMatch?.(a.hash)?.catalog.title||a.name
function withCatalog(a:ShelfAsset):ShelfAsset {
  const b=latest.catalogMatch?.(a.hash)
  if(!b)return a
  return {...a,creator:a.creator||b.creator,sourceUrl:a.sourceUrl||b.sourceUrl,catalog:a.catalog||b.catalog}
}
type Related='similar'|'similarSize'|'sameSet'|'possibleDuplicate'
let refresh:(()=>void)|undefined
export function drawShelf(props:Props) {
  latest=props
  refresh??=mount()
  refresh()
}

function mount(){
  const root=document.getElementById('assets')!
  const search=document.getElementById('search') as HTMLInputElement
  const only=document.getElementById('favorites') as HTMLInputElement
  const shelf=root.closest('aside')!
  const controls=element('div','','toy-controls')
  const recentCollections=select('Collection',[
    ['','All models'],['new','Recently imported'],['used','Recently used'],['unused','New & unused'],['projects','In saved layouts'],
    ['a1','A1 bounds fit'],['infantry','Infantry scale'],['review','Print review'],['unknown','Uncertain'],['duplicates','Duplicate imports']
  ])
  const sort=select('Sort models',[['','Newest'],['name','Name'],['long','Longest side'],['short','Shortest first'],['height','Height'],['category','Category'],['bytes','File size']])
  const shape=select('Shape filter',[['','All shapes'],...shapes.map(n=>[n,n])])
  shape.id='shelf-shape'
  const category=select('Category',[['','All categories'],...TOYBOX_CATEGORIES.map(n=>[n,n])])
  const mode=select('Shelf view',[['grid','Grid'],['list','List']])
  const size=element('input')
  size.type='range';size.min='108';size.max='208';size.step='10';size.value='138'
  size.setAttribute('aria-label','Thumbnail size')
  size.title='Thumbnail size'
  try {
    if(localStorage.getItem('ifs:shelf:mode')==='list')mode.value='list'
    size.value=localStorage.getItem('ifs:shelf:size')||size.value
  } catch { /* ephemeral settings */ }
  search.placeholder='Name, artist, category, tag'
  search.setAttribute('aria-label','Find models by name, artist, category or tags')
  const view=element('div','','toy-options')
  const count=element('span')
  count.id='shelf-count'
  count.setAttribute('aria-live','polite')
  view.append(mode,size,only.closest('label')!,count)
  controls.append(recentCollections,sort,category,shape)
  const banner=element('div','','toy-banner')
  const bulk=element('div','','toy-banner')
  const hint=element('small','','toy-hint')
  root.before(controls,view,banner,bulk,hint)
  root.setAttribute('aria-label','Shelf models. Arrows to navigate, Space to inspect, Enter to place.')
  const plane=element('div','','toy-plane')
  const chosen=new Set<string>()
  let rows:ShelfAsset[]=[], favorites=new Set<string>(), anchor='', cursor=''
  let batch=new Set<string>(), focusBatch=false, backScroll=0
  let relation:{asset:ShelfAsset;kind:Related}|undefined
  let columns=1, pitch=200, lastStart=-1, lastEnd=-1, modal=false
  let menu:HTMLDialogElement|undefined
  const cards=new Map<number,HTMLElement>()
  const proxies=new WeakMap<HTMLCanvasElement,ShelfAsset>()
  observer=new IntersectionObserver(entries=>{
    for(const entry of entries) {
      const c=entry.target as HTMLCanvasElement
      if(!c.isConnected)continue
      if(entry.isIntersecting&&!c.dataset.ready)waiting.set(c,proxies.get(c)!)
      else waiting.delete(c)
    }
    void next()
  },{root,rootMargin:'120px 0px'})
  function reset(){
    focusBatch=false; relation=undefined
    search.value=shape.value=category.value=recentCollections.value=''
    only.checked=false
    render(0)
  }
  function filtered(){
    const now=Date.now()
    const collection=recentCollections.value
    const intent=parseBuildQuery(search.value)
    const all=Array.from(latest.assets.values()).reverse()
    if(focusBatch)return all.filter(a=>batch.has(a.hash))
    const list=all.filter(a=>{
      if(only.checked&&!favorites.has(a.hash))return false
      if(relation&&(a.hash===relation.asset.hash||!relatedAssets(withCatalog(relation.asset),withCatalog(a))[relation.kind]))return false
      if(category.value&&info(a).category!==category.value)return false
      if(search.value||shape.value){
        const data=info(a)
        const model=withCatalog(a)
        if((intent.a1||intent.roles.length)&&!matchesBuildQuery(deriveBuildTraits(model),intent))return false
        if(!matches(model,intent.text,shape.value,[data.category,...data.tags].join(' ')))return false
      }
      switch(collection){
        case 'new': return now-recent(a)<30*86400000
        case 'used': return !!used(a)
        case 'unused': return !used(a)&&now-recent(a)<30*86400000
        case 'projects': return latest.projectHashes?.has(a.hash)??false
        case 'infantry': return info(a).infantryScale
        case 'a1': return info(a).fitA1
        case 'review': return info(a).review.length>0
        case 'unknown': return info(a).uncertain
        case 'duplicates': return !!a.toybox?.duplicateCount
      }
      return true
    })
    return list.sort((a,b)=>{
      switch(sort.value){
        case 'name': return byName.compare(display(a),display(b))
        case 'category': return byName.compare(info(a).category,info(b).category)
        case 'long': return largest(b)-largest(a)
        case 'short': return largest(a)-largest(b)
        case 'height': return dimensions(b)[2]-dimensions(a)[2]
        case 'bytes': return b.byteLength-a.byteLength
        default:return collection==='used'?used(b)-used(a):recent(b)-recent(a)
      }
    })
  }
  function updateSelection(){
    for(const [i,node] of cards) {
      node.setAttribute('aria-selected',String(chosen.has(rows[i].hash)))
      node.tabIndex=rows[i].hash===cursor?0:-1
    }
    bulk.hidden=chosen.size<2
    if(!bulk.hidden){
      const mark=Array.from(chosen).some(h=>!favorites.has(h))
      const fav=button(mark?'Favorite selected':'Unfavorite selected',()=>{
        if(!latest.canMutate())return
        latest.favoriteMany([...chosen],mark)
      })
      fav.disabled=!latest.canMutate()
      bulk.replaceChildren(element('span',chosen.size+' selected'),fav,button('Clear selection',()=>{chosen.clear();updateSelection()},'×'))
    }
  }
  function choose(i:number,e:MouseEvent|KeyboardEvent){
    cursor=rows[i].hash
    const from=e.shiftKey?rows.findIndex(a=>a.hash===anchor):-1
    if(!e.ctrlKey&&!e.metaKey)chosen.clear()
    if(e.shiftKey&&from>=0){
      for(let j=Math.min(i,from);j<=Math.max(i,from);j++)chosen.add(rows[j].hash)
    } else {
      anchor=cursor
      if(chosen.has(cursor))chosen.delete(cursor)
      else chosen.add(cursor)
    }
    updateSelection()
    cards.get(i)?.focus({preventScroll:true})
  }
  async function open(i:number){
    const a=rows[i], node=cards.get(i)
    if(modal||!node)return
    modal=true
    let item=a
    if(a.previewPending&&!a.preview.length) {
      try {item={...a,preview:await latest.getPreview(a.hash)}} catch { /* permit metadata editing */ }
    }
    inspect(node,withCatalog(item),latest.edit,latest.canMutate,latest.editableCategory(a.hash),()=>{
      modal=false
      render(root.scrollTop)
      cards.get(rows.findIndex(x=>x.hash===a.hash))?.focus({preventScroll:true})
    })
  }
  function context(i:number,x?:number,y?:number){
    const node=cards.get(i)!, a=rows[i]
    const rect=node.getBoundingClientRect()
    menu?.close()
    const d=menu=element('dialog','','toy-menu')
    d.setAttribute('aria-label','Actions for '+display(a))
    const option=(label:string,run:()=>void,disabled=false)=>{
      const b=button(label,()=>{d.close();run()})
      b.disabled=disabled; d.append(b)
    }
    option('Inspect & edit tags',()=>void open(i))
    option('Place on Table',()=>latest.place(a.hash),!latest.canMutate()||(!a.previewPending&&!a.preview.length))
    option(favorites.has(a.hash)?'Remove favorite':'Favorite model',()=>latest.toggle(a.hash),!latest.canMutate())
    const relate=(kind:Related,label:string)=>option(label,()=>{
      reset();relation={asset:a,kind};render(0)
    })
    relate('similar','Find similar shapes')
    relate('similarSize','Comparable dimensions')
    relate('sameSet','Likely same set · not verified to mate')
    relate('possibleDuplicate','Possible duplicates')
    option('Close',()=>node.focus())
    d.onclick=e=>{if(e.target===d)d.close()}
    d.onclose=()=>{if(menu===d)menu=undefined;d.remove()}
    document.body.append(d);d.showModal()
    d.style.left=Math.max(0,Math.min(x??rect.left,innerWidth-d.offsetWidth))+'px'
    d.style.top=Math.max(0,Math.min(y??rect.top,innerHeight-d.offsetHeight))+'px'
  }
  function card(i:number){
    const a=rows[i], fav=favorites.has(a.hash), meta=info(a)
    const article=element('article','','asset')
    article.dataset.hash=a.hash
    article.setAttribute('aria-label',display(a))
    article.title=display(a)+' · '+meta.category+' · '+shapeOf(a.bounds)+'\nDrag onto Table · Space to inspect · Ctrl / Shift to select'
    const picture=element('div','','toy-picture')
    const ready=!!a.preview.length||!!a.previewPending
    if(ready){
      const c=element('canvas')
      c.width=16;c.height=9
      c.setAttribute('aria-label','Display sample of '+a.name)
      picture.append(c);proxies.set(c,a)
      observer!.observe(c)
    } else {
      const repair=button('Rebuild preview',()=>{if(latest.canRebuild())latest.rebuild(a.hash)})
      repair.disabled=!latest.canRebuild()
      picture.append(element('small','Preview unavailable'),repair)
    }
    if(ready&&latest.tableHashes?.has(a.hash))picture.append(element('span','On Table','toy-badge'))
    const desc=element('div','','toy-caption')
    desc.append(element('b',display(a)))
    if(display(a)!==a.name)desc.append(element('span',a.name,'sr'))
    if(a.creator)desc.append(element('small',a.creator,'byline'))
    else desc.append(element('small',meta.category))
    desc.append(element('small','Overall '+dimensions(a).map(x=>+x.toFixed(1)).join(' × ')+' mm'))
    const acts=element('div','','toy-actions')
    const toggle=button(fav?'Remove favorite':'Favorite model',()=>{if(latest.canMutate())latest.toggle(a.hash)},fav?'★':'☆')
    toggle.disabled=!latest.canMutate()
    toggle.setAttribute('aria-pressed',String(fav))
    const place=button('Place on Table',()=>{if(latest.canMutate())latest.place(a.hash)},'+ Place')
    place.disabled=!ready||!latest.canMutate()
    const inspectButton=element('summary','Inspect')
    inspectButton.tabIndex=0
    inspectButton.setAttribute('role','button')
    inspectButton.onclick=e=>{e.preventDefault();e.stopPropagation();void open(i)}
    inspectButton.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();inspectButton.click()}}
    acts.append(place,inspectButton,button('More actions',()=>context(i),'⋯'))
    article.append(picture,desc,toggle,acts)
    article.onclick=e=>{if(!(e.target as Element).closest('dialog,button,summary'))choose(i,e)}
    article.ondblclick=e=>{if(!(e.target as Element).closest('dialog,button,summary'))void open(i)}
    article.oncontextmenu=e=>{
      if((e.target as Element).closest('dialog'))return
      e.preventDefault();context(i,e.clientX,e.clientY)
    }
    article.draggable=!!ready&&latest.canMutate()
    article.ondragstart=e=>{
      if(!ready||!latest.canMutate()||(e.target as Element).closest('dialog,button,summary')){e.preventDefault();return}
      e.dataTransfer?.setData('application/x-ifs-asset',a.hash)
    }
    article.onkeydown=e=>{
      if(e.target!==article)return
      const moves:Record<string,number>={ArrowLeft:i-1,ArrowRight:i+1,ArrowDown:i+columns,ArrowUp:i-columns,Home:0,End:rows.length-1}
      if(Object.hasOwn(moves,e.key)){
        e.preventDefault()
        const j=Math.min(rows.length-1,Math.max(moves[e.key],0))
        const top=Math.floor(j/columns)*pitch
        if(top<root.scrollTop) root.scrollTop=top
        else if(top+pitch>root.scrollTop+root.clientHeight)root.scrollTop=top+pitch-root.clientHeight
        windowRows()
        choose(j,e)
      } else if(e.key===' '){e.preventDefault();void open(i)}
      else if(e.key==='Enter'){e.preventDefault();place.click()}
      else if(e.key==='ContextMenu'||(e.shiftKey&&e.key==='F10')){e.preventDefault();context(i)}
      else if(e.key==='Escape'){chosen.clear();updateSelection()}
    }
    return article
  }
  function windowRows(){
    if(modal||!rows.length)return
    const start=Math.max(0,Math.floor(root.scrollTop/pitch)-2)*columns
    const end=Math.min(rows.length,(Math.ceil((root.scrollTop+root.clientHeight)/pitch)+2)*columns)
    if(start===lastStart&&end===lastEnd)return
    lastStart=start;lastEnd=end
    for(const [i,node] of cards)if(i<start||i>=end){
      const c=node.querySelector('canvas')
      if(c){observer!.unobserve(c); waiting.delete(c)}
      cards.delete(i);node.remove()
    }
    let nextNode:HTMLElement|null=null
    for(let i=end-1;i>=start;i--){
      let node=cards.get(i)
      if(!node){
        node=card(i)
        node.style.top=Math.floor(i/columns)*pitch+'px'
        node.style.left=(i%columns)*100/columns+'%'
        cards.set(i,node)
        plane.insertBefore(node,nextNode)
      }
      nextNode=node
    }
    if(!Array.from(cards.keys()).some(i=>rows[i].hash===cursor))cursor=rows[start]?.hash??''
    updateSelection()
  }
  function layout(scroll?:number){
    if(modal||!rows.length)return
    const index=Math.floor(root.scrollTop/pitch)*columns
    const list=mode.value==='list'
    columns=list?1:Math.max(1,Math.floor(plane.clientWidth/Number(size.value)))
    pitch=list?96:Math.max(90,Math.round(plane.clientWidth/columns*.64))+100
    plane.classList.toggle('toy-list',list)
    plane.classList.toggle('toy-small',!list&&plane.clientWidth/columns<139)
    plane.style.setProperty('--slot',100/columns+'%')
    plane.style.setProperty('--pitch',pitch+'px')
    plane.style.height=Math.ceil(rows.length/columns)*pitch+'px'
    observer?.disconnect();waiting.clear()
    plane.replaceChildren();cards.clear()
    lastStart=lastEnd=-1
    root.scrollTop=scroll??Math.floor(index/columns)*pitch
    windowRows()
  }
  function render(scroll:number){
    if(modal)return
    menu?.close()
    if(incoming.length){
      batch=new Set(incoming);incoming=[]
      focusBatch=false
      if(!search.value&&!only.checked&&!shape.value&&!category.value&&!recentCollections.value&&!relation&&!sort.value)scroll=0
    }
    favorites=new Set(latest.favorites)
    rows=filtered()
    const valid=new Set(rows.map(a=>a.hash))
    for(const h of chosen)if(!valid.has(h))chosen.delete(h)
    count.textContent=rows.length+' / '+latest.assets.size
    banner.hidden=!relation&&!batch.size
    banner.replaceChildren()
    if(focusBatch)banner.append(element('span','Latest batch'),button('Back',()=>{focusBatch=false;render(backScroll)}))
    else {
      if(batch.size)banner.append(element('span',batch.size+' in batch'),button('Show batch',()=>{backScroll=root.scrollTop;focusBatch=true;render(0)}),button('Dismiss batch',()=>{batch.clear();render(root.scrollTop)},'×'))
      if(relation)banner.append(button('Clear related filter',()=>{relation=undefined;render(0)},(relation.kind==='sameSet'?'Likely same set · not verified to mate · ':'Related to ')+display(relation.asset)+' ×'))
    }
    hint.textContent=focusBatch?'Filters paused for this batch':recentCollections.value==='a1'?'As oriented · size only, not a print check':recentCollections.value==='new'||recentCollections.value==='unused'?'Imported in the last 30 days':''
    hint.hidden=!hint.textContent
    bulk.hidden=true
    if(!rows.length){
      observer?.disconnect();waiting.clear();cards.clear()
      const empty=element('div','','toy-empty')
      if(latest.assets.size)empty.append(element('b','No matches'),button('Clear filters',reset))
      else empty.append(element('b','Your collection starts here.'),element('p','Drop STL files or folders here to keep them off the Table until you need them.'))
      root.replaceChildren(empty)
      return
    }
    if(!plane.isConnected)root.replaceChildren(plane)
    layout(scroll)
  }
  const filter=()=>{focusBatch=false;render(0)}
  search.oninput=filter
  for(const el of [only,shape,category,recentCollections,sort])el.onchange=filter
  const preference=()=>{
    try {localStorage.setItem('ifs:shelf:mode',mode.value);localStorage.setItem('ifs:shelf:size',size.value)}catch{}
    size.disabled=mode.value==='list'
    layout()
  }
  size.disabled=mode.value==='list'
  size.oninput=mode.onchange=preference
  shelf.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&focusBatch&&!modal){focusBatch=false;render(backScroll);search.focus()}
  })
  root.onscroll=windowRows
  let width=0
  new ResizeObserver(()=>{
    if(width!==root.clientWidth){width=root.clientWidth;layout()}
    else windowRows()
  }).observe(root)
  return ()=>render(root.scrollTop)
}
