import {TOYBOX_CATEGORIES} from './toyboxIntelligence'

export const SAVED_CATEGORY_KEY = 'ifs:shelf:saved-categories:1'
export const CATEGORY_LIMIT = 64
export const CATEGORY_AUDIT_LIMIT = 16

export type SavedCategory = {
  hash:string
  from:string
  category:string
  rule:string
}
export type CategoryAudit = SavedCategory & { event:'applied'|'undone' }
export type CategoryLedger = { overrides:SavedCategory[]; audit:CategoryAudit[] }
const empty=():CategoryLedger=>({overrides:[],audit:[]})
const categorySet=new Set(TOYBOX_CATEGORIES.filter(c=>c!=='Unclassified'))
const valid=(v:unknown):v is SavedCategory=>{
  if(!v||typeof v!=='object')return false
  const x=v as Partial<SavedCategory>
  return typeof x.hash==='string'&&/^[a-f0-9]{64}$/.test(x.hash)&&
    typeof x.category==='string'&&categorySet.has(x.category)&&
    typeof x.from==='string'&&x.from.length>0&&x.from.length<=128&&
    typeof x.rule==='string'&&x.rule.length>0&&x.rule.length<=128
}

export function decodeCategoryLedger(raw:string|null):CategoryLedger{
  if(!raw)return empty()
  // Corrupt or newer data is never silently overwritten by a mutation.
  if(raw.length>65536)throw Error('Saved categories are too large to read safely.')
  const value=JSON.parse(raw)
  if(value?.version!==1||!Array.isArray(value.overrides)||!Array.isArray(value.audit)||
     value.overrides.length>CATEGORY_LIMIT||value.audit.length>CATEGORY_AUDIT_LIMIT||
     !value.overrides.every(valid)||new Set(value.overrides.map((x:SavedCategory)=>x.hash)).size!==value.overrides.length||
     !value.audit.every((x:CategoryAudit)=>(x?.event==='applied'||x?.event==='undone')&&valid(x)))
    throw Error('Saved categories could not be verified.')
  const copy=({hash,from,category,rule}:SavedCategory):SavedCategory=>({hash,from,category,rule})
  return {overrides:value.overrides.map(copy),audit:value.audit.map((x:CategoryAudit)=>({...copy(x),event:x.event}))}
}

export function categoryChange(ledger:CategoryLedger,event:'applied'|'undone',item:SavedCategory):CategoryLedger{
  if(!valid(item))throw Error('This category could not be saved.')
  const active=ledger.overrides.find(x=>x.hash===item.hash)
  if(event==='applied'&&(active||ledger.overrides.length>=CATEGORY_LIMIT))
    throw Error(active?'This model already has a saved category. Undo it first.':'Saved categories are full. Undo one before saving another.')
  if(event==='undone'&&(!active||active.category!==item.category||active.from!==item.from||active.rule!==item.rule))
    throw Error('The saved category changed. Reopen Discover and try again.')
  const entry=event==='undone'?active!:item
  return {
    overrides:event==='applied'?[...ledger.overrides,entry]:ledger.overrides.filter(x=>x.hash!==entry.hash),
    audit:[...ledger.audit.slice(1-CATEGORY_AUDIT_LIMIT),{...entry,event}],
  }
}
