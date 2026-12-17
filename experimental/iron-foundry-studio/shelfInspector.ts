import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type { ShelfAsset } from './storage'
import { TOYBOX_CATEGORIES, classifyAsset } from './toyboxIntelligence'
import { shapeOf } from './shelfFilter'
import {overallMeasurement, clearOpening, checkOpening} from './toyboxMeasurements'
import {deriveBuildTraits} from './toyboxSemantic'

export function element<K extends keyof HTMLElementTagNameMap>(name: K, text = '', className = '') {
  const node = document.createElement(name)
  node.textContent = text
  node.className = className
  return node
}

export function dimensions(a:ShelfAsset) {
  return a.bounds.max.map((v,i) => v-a.bounds.min[i])
}

// Only one active inspector. Keep its WebGL context for reuse but release
// geometry on close. Never translate, recenter, or otherwise edit shared arrays.
let renderer: THREE.WebGLRenderer | undefined
function orbit(host:HTMLElement, a:ShelfAsset) {
  renderer ??= new THREE.WebGLRenderer({antialias:true,alpha:true})
  const view = renderer
  view.setPixelRatio(Math.min(window.devicePixelRatio,2))
  const canvas = view.domElement
  host.append(canvas)
  const camera = new THREE.PerspectiveCamera(34,1,.01,100)
  const scene = new THREE.Scene()
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position',new THREE.BufferAttribute(a.preview,3))
  const mat = new THREE.MeshStandardMaterial({color:0xe1c8a6,side:THREE.DoubleSide,flatShading:true})
  const mesh = new THREE.Mesh(geometry,mat)
  const radius = Math.max(.0001,Math.hypot(...dimensions(a))/2)
  mesh.scale.setScalar(1/radius)
  mesh.position.set(...a.bounds.min.map((x,i)=>-(x+a.bounds.max[i])/(2*radius)) as [number,number,number])
  const key = new THREE.DirectionalLight(0xfff2dd,3.2)
  key.position.set(-2,-4,6)
  const rim = new THREE.DirectionalLight(0xbbdbff,2)
  rim.position.set(1,4,2)
  scene.add(mesh,key,rim,new THREE.HemisphereLight(0xffffff,0xa2917e,1.1))
  camera.up.set(0,0,1)
  camera.position.set(2.25,-2.85,1.8)
  const controls = new OrbitControls(camera,canvas)
  controls.enablePan = false
  controls.minDistance = .15
  controls.maxDistance = 15
  const paint = ()=>view.render(scene,camera)
  const resize = new ResizeObserver(()=>{
    const w=host.clientWidth, h=host.clientHeight
    if (!w||!h) return
    view.setSize(w,h,false)
    camera.aspect=w/h
    camera.updateProjectionMatrix()
    paint()
  })
  resize.observe(host)
  controls.addEventListener('change',paint)
  return ()=>{
    resize.disconnect()
    controls.dispose()
    geometry.dispose()
    mat.dispose()
    view.renderLists.dispose()
    canvas.remove()
  }
}

export type Edit = (hash:string, patch:{category?:string;tags?:string[]})=>Promise<void>

export function inspect(article:HTMLElement, a:ShelfAsset, edit:Edit, canMutate:()=>boolean, editableCategory:string|undefined, done:()=>void) {
  const d = element('dialog','','toy-inspector')
  const title = a.catalog?.title || a.name
  d.setAttribute('aria-label','Inspect '+title)
  const close = element('button','Close')
  close.onclick=()=>d.close()
  const top=element('div','','toy-heading')
  top.append(element('h1',title),close)
  const view = element('div','','toy-view')
  const info = classifyAsset(a)
  const facts = element('dl')
  const row = (name:string,value?:string) => {
    if(value) facts.append(element('dt',name),element('dd',value))
  }
  const overall=overallMeasurement(a.bounds)
  row('Overall footprint',overall?overall.footprint+' (X × Y)':'Not measured')
  row('Overall height',overall?overall.height+' (Z)':'Not measured')
  row('Clear opening',clearOpening)
  row('Check clearance',checkOpening)
  row('Shape',shapeOf(a.bounds))
  row('Mesh',a.triangles.toLocaleString()+' triangles · '+(a.byteLength/1048576).toFixed(2)+' MiB')
  row(a.toybox?.sourcePath?'Imported from':'Imported filename',a.toybox?.sourcePath || a.name)
  row('Artist',a.creator)
  row('Origin',a.sourceUrl)
  const savedSuggestion=info.manual&&!editableCategory
  row('Category',info.category+' · '+(savedSuggestion?'Saved suggestion':info.manual?'Edited':info.uncertain?'Uncertain':'Automatic suggestion'))
  row('Evidence',savedSuggestion?'Confirmed filename rule. Undo in Discover → Saved categories.':info.reason)
  const traits=deriveBuildTraits(a)
  const evidence=(values:typeof traits.variants|typeof traits.roles)=>values.map(x=>
    x.id+' ('+(x.source==='user'?'your tag':x.source==='catalog'?'catalog':'inferred from name')+')').join(' · ')
  row('Build roles',evidence(traits.roles))
  row('Variant hints',evidence(traits.variants))
  row('A1 bounds',traits.compatibility.a1Bounds==='within'?'Within nominal A1 bounds; slicing not verified.':
    traits.compatibility.a1Bounds==='outside'?'Exceeds nominal A1 bounds in the original orientation.':'Unverified.')
  row('Mating edges','Not verified · use Table → Check contact.')
  row('Tags',info.tags.join(' · '))
  row('Review',info.review.join(' · '))
  const form=element('form')
  const category=element('select')
  category.add(new Option('Automatic',''))
  for (const key of TOYBOX_CATEGORIES) category.add(new Option(key,key))
  category.value=editableCategory??''
  const initialCategory=category.value
  const tags=element('input')
  tags.maxLength=240
  tags.value=a.toybox?.tags?.join(', ')??''
  tags.placeholder='Automatic · separate custom tags with commas'
  const catLabel=element('label','Category')
  catLabel.append(category)
  const tagLabel=element('label','My tags · clear to use automatic tags')
  tagLabel.append(tags)
  const error=element('output')
  const save=element('button','Save tags','gold')
  save.disabled=!canMutate()
  form.append(catLabel,tagLabel,save,error)
  form.onsubmit=async e=>{
    e.preventDefault()
    if(!canMutate()||save.disabled)return
    const list=tags.value.split(',').map(x=>x.trim()).filter(Boolean)
    save.disabled=true
    try {
      await edit(a.hash,{...(category.value!==initialCategory?{category:category.value||undefined}:{}),tags:list.length?list:undefined})
      d.close()
    } catch {
      error.textContent='Could not save changes. Check local storage.'
      save.disabled=false
    }
  }
  d.onkeydown=e=>e.stopPropagation()
  d.append(top,view,element('small','Display sample · drag to turn · scroll to zoom · measurements assume STL units are mm.'),facts,form)
  article.append(d)
  d.showModal()
  let release:(()=>void)|undefined
  if(a.preview.length) {
    try { release=orbit(view,a) } catch { view.textContent='3D preview unavailable.' }
  } else view.hidden=true
  d.onclose=()=>{ release?.(); d.remove(); done() }
}
