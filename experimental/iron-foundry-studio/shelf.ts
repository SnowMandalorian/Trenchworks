import './shelf.css'
import {matches, shapeOf, shapes} from './shelfFilter'
import {width, height} from './shelfRaster'
import type {ShelfAsset} from './storage'

type Props = {
  assets: ReadonlyMap<string, ShelfAsset>
  favorites: readonly string[]
  canMutate: () => boolean
  place: (hash: string) => void
  toggle: (hash: string) => void
  canRebuild: () => boolean
  rebuild: (hash: string) => void
}

function element<K extends keyof HTMLElementTagNameMap>(name: K, text = '', className = '') {
  const node = document.createElement(name)
  node.textContent = text
  node.className = className
  return node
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

function next() {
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
      worker.postMessage({preview: a.preview, bounds: a.bounds})
    } catch { fail() }
  }
}

function localKey(hash: string) { return 'ifs:shelf-tags:1:'+hash }
function localTags(hash: string) {
  try { return localStorage.getItem(localKey(hash))?.slice(0,240) ?? '' }
  catch { return '' }
}

function tagsEditor(a: ShelfAsset, tags: string, props: Props) {
  const details = element('details')
  const catalog = [...(a.catalog?.tags ?? []), ...(a.catalog?.collections ?? [])]
  details.append(element('summary', tags ? 'My tags: '+tags : 'Tags & source'))
  if (catalog.length) details.append(element('div', catalog.join(' · ')))
  if (a.sourceUrl) details.append(element('div', a.sourceUrl))
  const form = element('form')
  const label = element('label','My tags on this device')
  const input = element('input')
  input.placeholder = 'e.g. gate, courtyard'
  input.value = tags
  input.maxLength = 240
  input.disabled = !props.canMutate()
  const save = element('button','Save tags')
  save.disabled = input.disabled
  const error = element('div','','tag-error')
  error.setAttribute('role','alert')
  label.append(input)
  form.append(label,save,error)
  form.onsubmit = e => {
    e.preventDefault()
    if (!props.canMutate()) return
    const value = input.value.trim()
    try {
      if (value) localStorage.setItem(localKey(a.hash),value)
      else localStorage.removeItem(localKey(a.hash))
    } catch {
      error.textContent = 'Tags not saved. Check local storage.'
      return
    }
    drawShelf(props)
  }
  details.append(form)
  return details
}

function card(a: ShelfAsset, favorite: boolean, tags: string, props: Props) {
  const article = element('article','','asset')
  const canvas = element('canvas')
  canvas.width = 16
  canvas.height = 9
  canvas.setAttribute('aria-label','Shaded display sample of '+a.name)
  const title = a.catalog?.title
  const displayed = a.preview.length > 0
  article.append(displayed ? canvas : element('small','Preview unavailable','preview-unavailable'), element('b',title || a.name))
  if (title && title !== a.name) article.append(element('small',a.name))
  if (a.creator) {
    const credit = element('small',a.creator,'byline')
    credit.title = a.sourceUrl ?? ''
    article.append(credit)
  }
  const shape = shapeOf(a.bounds)
  article.append(element('small',a.catalog?.category ? a.catalog.category+' · '+shape : shape))
  article.append(element('small',a.bounds.min.map((v,i)=>(a.bounds.max[i]-v).toFixed(1)).join(' × ')+' mm'))
  article.append(element('small',(a.byteLength/1048576).toFixed(2)+' MiB · '+a.triangles.toLocaleString()+' triangles'))
  const actions = element('div','','acts')
  const toggle = element('button',favorite?'★':'☆')
  toggle.setAttribute('aria-label',favorite?'Remove favorite':'Favorite model')
  toggle.onclick = () => { if (props.canMutate()) props.toggle(a.hash) }
  const place = element('button','Place on Table')
  place.onclick = () => { if (props.canMutate()) props.place(a.hash) }
  place.disabled = !displayed || !props.canMutate()
  toggle.disabled = !props.canMutate()
  actions.append(toggle,place)
  if (!displayed) {
    const repair = element('button','Rebuild preview')
    repair.disabled = !props.canRebuild()
    repair.onclick = () => { if (props.canRebuild()) props.rebuild(a.hash) }
    actions.append(repair)
  }
  article.append(actions,tagsEditor(a,tags,props))
  article.draggable = displayed && props.canMutate()
  article.ondragstart = e => {
    if (!displayed || !props.canMutate() || (e.target instanceof Element && e.target.closest('details'))) {
      e.preventDefault()
      return
    }
    e.dataTransfer?.setData('application/x-ifs-asset',a.hash)
  }
  return {article,canvas}
}

export function drawShelf(props: Props) {
  const root = document.getElementById('assets')!
  const search = document.getElementById('search') as HTMLInputElement
  const only = document.getElementById('favorites') as HTMLInputElement
  let shape = document.querySelector<HTMLSelectElement>('#shelf-shape')
  if (!shape) {
    search.placeholder = 'Name, artist, category, tag'
    search.setAttribute('aria-label','Find models by name, artist, category or tags')
    const row = element('label','Shape filter','shape-row')
    row.title = 'Based on the original STL dimensions (Z up), not appearance.'
    shape = element('select')
    shape.id = 'shelf-shape'
    shape.setAttribute('aria-label','Shape filter')
    shape.add(new Option('All shapes',''))
    for (const name of shapes) shape.add(new Option(name,name))
    const count = element('span')
    count.id = 'shelf-count'
    count.setAttribute('aria-live','polite')
    only.setAttribute('aria-label','Favorites only')
    row.append(shape)
    search.after(row)
    only.closest('label')?.append(count)
  }
  shape.onchange = () => drawShelf(props)
  const scroll = [search,shape,only].includes(document.activeElement as HTMLInputElement) ? 0 : root.scrollTop
  observer?.disconnect()
  waiting.clear()
  const proxies = new Map<HTMLCanvasElement,ShelfAsset>()
  const active = observer = new IntersectionObserver(entries => {
    if (observer !== active) return
    for (const entry of entries) {
      const canvas = entry.target as HTMLCanvasElement
      if (entry.isIntersecting && !canvas.dataset.ready) waiting.set(canvas,proxies.get(canvas)!)
      else waiting.delete(canvas)
      // Release offscreen canvas backing stores, not only the LRU entries.
      if (!entry.isIntersecting && canvas.dataset.ready) {
        canvas.width = 16
        canvas.height = 9
        delete canvas.dataset.ready
      }
    }
    next()
  }, {root,rootMargin:'120px 0px'})
  const fragment = document.createDocumentFragment()
  const favorites = new Set(props.favorites)
  let shown = 0
  for (const a of props.assets.values()) {
    const fav = favorites.has(a.hash)
    if (only.checked && !fav) continue
    const tags = localTags(a.hash)
    if (!matches(a, search.value, shape.value, tags)) continue
    const {article,canvas} = card(a,fav,tags,props)
    if (a.preview.length) proxies.set(canvas,a)
    shown++
    fragment.append(article)
  }
  document.getElementById('shelf-count')!.textContent = shown+' / '+props.assets.size
  if (!shown) fragment.append(element('p',props.assets.size?'No matching pieces.':'Imported models will appear here.'))
  root.replaceChildren(fragment)
  root.scrollTop = scroll
  proxies.forEach((_,canvas) => active.observe(canvas))
}
