import {buildVisualSketch} from './toyboxSketch'
export {buildVisualSketch} from './toyboxSketch'
import type { ShelfAsset } from './storage'
import { shapeOf } from './shelfFilter'

// Only inspect the Shelf projection. No source bytes, network, or file reads.
type Input = Pick<ShelfAsset,'name'|'catalog'|'hash'|'triangles'|'bounds'> & {
  preview?: Float32Array
  visualSketch?: Uint8Array
  toybox?: { category?: string; tags?: string[]; sourcePath?: string }
}

// Specific compound nouns outrank general terms. Keep ambiguous parts searchable
// without inferring e.g. a complete tank from a turret or a fuel tank.
const nouns: [string,RegExp][] = [
  ['Weapons teams', /\b(?:heavy weapons? teams?|weapons? teams?|mortar teams?|hwt)\b/],
  ['Heavy infantry', /\b(?:heavy infantry|terminators?|gravis|ogryns?)\b/],
  ['Characters & officers', /\b(?:officers?|lieutenants?|captains?|commanders?|priests?|commissars?|characters?)\b/],
  ['Walkers', /\b(?:walkers?|dreadnoughts?|sentinels?|mechs?)\b/],
  ['Transports', /\b(?:transports?|apcs?|chimeras?|rhinos?|land raiders?)\b/],
  ['Aircraft', /\b(?:aircraft|airplanes?|flyers?|gunships?|jets?|bombers?|helicopters?)\b/],
  ['Infantry', /\b(?:infantry|guardsm[ae]n|cadians?|troopers?|space marines?|primaris|soldiers?|combat engineers?|snipers?)\b/],
  ['Trenches & fortifications', /\b(?:trench(?:es|line|work|works)?|fortifications?|bunkers?|redoubts?|dugouts?|emplacements?)\b/],
  ['Buildings & ruins', /\b(?:architecture|buildings?|ruins?|ruined building|houses?|cathedrals?|chapels?|towers?|factories|factory|bridges?)\b/],
  ['Barricades & walls', /\b(?:barricades?|walls?|barriers?|fences?|sandbags?|palisades?)\b/],
  ['Craters & landscape', /\b(?:craters?|landscape|hills?|cliffs?|rocks?|boulders?|trees?)\b/],
  ['Scatter terrain', /\b(?:scatter|crates?|barrels?|containers?|rubble|pipes?|fuel tanks?|water tanks?|storage tanks?|gas tanks?|supply boxes?)\b/],
  ['Tanks & armor', /\b(?:tanks?|armou?red vehicles?|leman russ|rogal dorn|baneblade)\b/],
  ['Bases', /\b(?:bases?|basing)\b/],
  ['Weapons & accessories', /\b(?:weapons?|accessories|accessory|pistols?|swords?|rifles?|lasguns?|turrets?|bolters?|helmets?|backpacks?|heads?|arms?)\b/],
  ['Modular terrain', /\b(?:tiles?|modular terrain|connectors?|floor sections?)\b/],
]
export const TOYBOX_CATEGORIES: readonly string[] = [...nouns.map(([name])=>name), 'Unclassified']

const details: [string,RegExp][] = [
  ['corner', /\b(?:corners?|bend|elbow|90 deg(?:rees?)?)\b/],
  ['T-junction', /\bt (?:junction|section|intersection)\b/],
  ['end cap', /\b(?:dead end|end ?caps?)\b/],
  ['stairs', /\b(?:stairs?|steps?|staircase|stairway)\b/],
  ['damaged', /\b(?:damaged?|ruined|broken|destroyed)\b/],
  ['supported', /\b(?:pre ?supported|supported)\b/],
  ['unsupported', /\b(?:un ?supported|no supports?)\b/],
  ['modular', /\b(?:modules?|modular|tiles?|connectors?)\b/],
  ['industrial', /\b(?:industrial|factory|refinery)\b/],
  ['duckboards', /\bduck ?boards?\b/],
  ['sandbags', /\bsand ?bags?\b/],
  ['90°', /\b90 (?:deg(?:rees?)?|corner)\b/],
]
const normalize = (s:string) => s.replace(/([a-z])([A-Z])/g,'$1 $2').replace(/°/g,' deg ')
  .normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim()
const folders = (a:Input) => a.toybox?.sourcePath?.split(/[\\/]/).slice(-3,-1) ?? []
const size = (a:Input) => a.bounds.max.map((m,i)=>m-a.bounds.min[i])
const valid = (d:number[]) => d.length===3 && d.every(v=>Number.isFinite(v)&&v>0)

export function classifyAsset(a:Input) {
  const c=a.catalog, override=a.toybox
  const title=normalize(a.name+' '+(c?.title??''))
  const metadata=normalize([...(c?.tags??[]),...(c?.collections??[])].join(' '))
  const folder=normalize(folders(a).join(' '))
  const primary=normalize(c?.category??'')
  const words=[title,primary,metadata].join(' ')
  const d=size(a), ok=valid(d), shape=shapeOf(a.bounds)
  const fitA1=ok && Math.max(...d)<=256
  const review:string[]=[]
  if(!ok) review.push('Check flat or invalid bounds')
  else if(!fitA1) review.push('Outside A1 bounds as oriented')
  else if(Math.min(...d)<0.35) review.push('Check units and thin geometry')
  const tags=new Set(c?.tags??[])
  if(ok) tags.add(shape.toLowerCase())
  for(const [tag,re] of details) if(re.test(words)) tags.add(tag)
  if(tags.has('supported')) review.push('Check authored supports before slicing')

  // Confidence is evidence strength, not a calibrated probability.
  const matches=nouns.flatMap(([name,re])=>{
    const match=re.exec(title) ?? re.exec(primary) ?? re.exec(metadata) ?? re.exec(folder)
    if(!match) return []
    const file=re.test(title), declared=re.test(primary), tagged=re.test(metadata)
    if(file||declared||tagged) tags.add(match[0])
    let score=file ? .84 : declared ? .78 : tagged ? .57 : .38
    if(file&&(declared||tagged||re.test(folder))) score+=.09
    if(ok && ((name==='Bases' && shape==='Flat') ||
      (name==='Infantry' && d[2]>=25 && d[2]<=48 && Math.max(d[0],d[1])<=45))) score+=.04
    return [{name,score,source:file?'Name':declared?'Catalog category':tagged?'Catalog tags':'Folder',token:match[0]}]
  }).sort((a,b)=>b.score-a.score)
  const [first,second]=matches
  const compatible: Record<string,string[]> = {
    'Trenches & fortifications':['Barricades & walls','Modular terrain'],
    'Buildings & ruins':['Barricades & walls','Modular terrain'],
    'Heavy infantry':['Infantry'], 'Weapons teams':['Infantry','Weapons & accessories'],
    'Characters & officers':['Infantry','Weapons & accessories'],
    'Infantry':['Weapons & accessories'],
    'Transports':['Tanks & armor'],
    'Scatter terrain': /\b(?:fuel|water|storage|gas) tanks?\b/.test(words) ? ['Tanks & armor'] : [],
  }
  const conflict=!!second && matches.slice(1).some(m=>
    first.score-m.score<.1 && !compatible[first.name]?.includes(m.name))
  const manual=!!override?.category?.trim()
  const confidence=manual ? 1 : !first ? 0 : conflict ? .55 : first.score
  const category=override?.category?.trim() || (confidence>=.65 ? first.name : 'Unclassified')
  const reason=manual ? 'Your category' : !first ? 'No reliable category signal'
    : conflict ? 'Mixed clues: '+first.token+' / '+second.token
    : first.source+': '+first.token
  const finalTags=override?.tags ?? [...tags]
  // A scale claim must be explicit: a 32 mm round base alone says nothing
  // about door clearance. Never infer scale from overall height of a building.
  const scaleText=normalize([words,...finalTags].join(' '))
  const infantryScale=/\b(?:(?:28|30|32)\s?mm|infantry scale|1 56)\b/.test(scaleText)
    && !/\b(?:base|bases|diameter)\b/.test(scaleText)
  return {category,tags:finalTags,confidence,manual,uncertain:category==='Unclassified',
    reason,fitA1,review,infantryScale}
}

// Tiny three-view vertex occupancy sketch, not a source fingerprint. Bounded
// sampling for dense shelves. Weak keys allow viewport buffers to be evicted.
const sketches=new WeakMap<Float32Array,Uint8Array>()
function sketch(a:Input) {
  if(a.visualSketch instanceof Uint8Array && a.visualSketch.length===192 &&
    a.visualSketch.every(v=>v<=1)) return a.visualSketch
  const p=a.preview
  if(!p) return
  const cached=sketches.get(p)
  if(cached) return cached
  const grid=buildVisualSketch(p,a.bounds)
  if(grid) sketches.set(p,grid)
  return grid
}
function visuallyRelated(a?:Uint8Array,b?:Uint8Array) {
  if(!a||!b) return false
  let union=0, common=0
  for(let i=0;i<a.length;i++) { union+=a[i]|b[i]; common+=a[i]&b[i] }
  return union>=12 && common/union>=.72
}

export function relatedAssets(a:Input,b:Input) {
  const da=size(a), db=size(b)
  const dimensions=valid(da)&&valid(db)
  const ordered=da.slice().sort((x,y)=>x-y), other=db.slice().sort((x,y)=>x-y)
  const similarSize=dimensions && ordered.every((v,i)=>Math.min(v,other[i])/Math.max(v,other[i])>=.85)
  const exactDuplicate=/^[a-f0-9]{64}$/.test(a.hash) && a.hash===b.hash
  const possibleDuplicate=!exactDuplicate && dimensions && a.triangles===b.triangles &&
    ordered.every((v,i)=>Math.abs(v-other[i])<.001)
  // Only an absolute evidence path has a unique parent. A selected folder
  // label may collide with another grant and never proves a common family.
  const fullFolder=(model:Input)=>{
    const candidate=model.toybox?.sourcePath?.replace(/\\/g,'/')??''
    if (!/^[a-z]:\//i.test(candidate)&&!candidate.startsWith('/'))return ''
    return candidate.slice(0,candidate.lastIndexOf('/')).toLowerCase()
  }
  const dir=fullFolder(a)
  const sameSet=!!(a.catalog?.collections.some(s=>s && b.catalog?.collections.includes(s)) ||
    (dir && dir===fullFolder(b) &&
      !/^(?:stls?|models?|downloads|desktop|files|supported|unsupported)$/.test(dir.split('/').at(-1)!)))
  const similar=dimensions && da.every((v,i)=>Math.abs(v/Math.max(...da)-db[i]/Math.max(...db))<.16)
    && visuallyRelated(sketch(a),sketch(b))
  return {sameSet,similarSize,possibleDuplicate,exactDuplicate,similar}
}
