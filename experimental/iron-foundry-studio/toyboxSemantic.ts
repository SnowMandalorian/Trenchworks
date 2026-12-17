import type { ShelfAsset } from './storage'

const roles = {
  'straight run': /\b(?:straight(?: run)?|straightaway|long trench|trenchline long)\b/,
  corner: /\b(?:corners?|bend|elbow|(?:45|90)(?: degrees?| deg)? (?:turn|trench))\b/,
  junction: /\b(?:junctions?|intersections?|crossroads|[txy] (?:section|junction))\b/,
  'end cap': /\b(?:end ?caps?|dead ends?|terminators? tile)\b/,
  transition: /\b(?:transitions?|adapt[eo]rs?|reducers?)\b/,
  entrance: /\b(?:entrances?|door(?:way)?s?|gateways?|gates?|hatches?|archways?)\b/,
  vertical: /\b(?:stairs?|stairways?|staircases?|ladders?|ramps?|lifts?)\b/,
  obstacle: /\b(?:obstacles?|barricades?|barriers?|barbed wire|tank traps?|hedgehogs?)\b/,
  cover: /\b(?:cover|sand ?bags?|breastworks?|parapets?)\b/,
  focal: /\b(?:focal(?: point)?|monuments?|statues?|obelisks?|shrines?|centerpieces?)\b/,
  crossing: /\b(?:bridges?|footbridges?|catwalks?|gangways?|walkways?)\b/,
} as const
const variants = {
  damaged: /\b(?:damaged?|ruined|ruins?|broken|destroyed|blown(?: out)?|collapsed)\b/,
  intact: /\b(?:intact|undamaged)\b/,
  mirrored: /\b(?:mirrored?|mirror variant)\b/,
  left: /\b(?:left|lh)\b/,
  right: /\b(?:right|rh)\b/,
  supported: /\b(?:pre ?supported|supported)\b/,
  unsupported: /\b(?:un ?supported|no supports?)\b/,
  '45°': /\b45 (?:degrees?|deg|turn|corner)\b/,
  '90°': /\b90 (?:degrees?|deg|turn|corner)\b/,
} as const
export type BuildRole=keyof typeof roles
type Source='filename'|'catalog'|'user'
export type EvidenceLabel<Id extends string=string>={id:Id;source:Source;phrase:string}
type Input=Pick<ShelfAsset,'name'|'bounds'|'catalog'> & {toybox?:{tags?:string[]}}
const normalize=(s:string)=>s.replace(/([a-z])([A-Z])/g,'$1 $2').replace(/°/g,' deg ')
  .normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim()

export function deriveBuildTraits(asset:Input) {
  const dimensions=asset.bounds.max.map((v,i)=>v-asset.bounds.min[i]) as [number,number,number]
  const dimensionsMm=dimensions.every(v=>Number.isFinite(v)&&v>0) ? dimensions : undefined
  const evidence:[Source,string][] = [
    ['user', normalize(asset.toybox?.tags?.join(' ')??'')],
    ['catalog',normalize([asset.catalog?.title,...(asset.catalog?.tags??[])].join(' '))],
    ['filename',normalize(asset.name.replace(/\.stl$/i,''))],
  ]
  function labels<Id extends string>(rules:Record<Id,RegExp>): EvidenceLabel<Id>[] {
    return (Object.keys(rules) as Id[]).flatMap(id=>{
      for(const [source,text] of evidence) {
        const phrase=text.match(rules[id])?.[0]
        if(phrase && !(id==='supported' && /\b(?:un ?supported|no supports?)\b/.test(text))) return [{id,source,phrase}]
      }
      return []
    })
  }
  const a1Bounds:'within'|'outside'|'unknown'=dimensionsMm ?
    dimensionsMm.every(v=>v<=256) ? 'within' : 'outside' : 'unknown'
  return {roles:labels(roles),variants:labels(variants),
    compatibility:{dimensionsMm,a1Bounds,connector:'unverified' as const}}
}

const queryAliases:Record<string,BuildRole>={
  corner:'corner', corners:'corner', junction:'junction', junctions:'junction',
  transition:'transition', transitions:'transition', entrance:'entrance',
  entrances:'entrance', vertical:'vertical', obstacle:'obstacle', obstacles:'obstacle',
  cover:'cover', focal:'focal', crossing:'crossing', crossings:'crossing',
  'end cap':'end cap','straight run':'straight run',
}

export function parseBuildQuery(query:string) {
  const roleSet=new Set<BuildRole>()
  let a1=false
  const text=normalize(query).replace(/\b(?:bambu )?a1\b/g,()=>{a1=true;return ' '})
    .replace(/\b(?:end cap|straight run|[a-z]+)\b/g,word=>{
      const role=Object.hasOwn(queryAliases,word) ? queryAliases[word] : undefined
      if(!role) return word
      roleSet.add(role)
      return ' '
    }).replace(/\s+/g,' ').trim()
  return {text,roles:[...roleSet],a1}
}

export function matchesBuildQuery(traits:ReturnType<typeof deriveBuildTraits>,query:ReturnType<typeof parseBuildQuery>) {
  return (!query.a1 || traits.compatibility.a1Bounds==='within') &&
    query.roles.every(id=>traits.roles.some(role=>role.id===id))
}
