/**
 * Off-app synthetic RESIN2FDM admission spike. Only tests import this file.
 * The production renderer, native IPC and Save As remain unchanged.
 * No persisted or externally supplied approval envelope is accepted by the app.
 */
import {createHash} from 'node:crypto'

export const SYNTHETIC_POLICY='ifs-synthetic-fast-path-v1:A1-0.2-0.06-HQ:tips-on:repair-off:autosupport-off'
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const isHash = s => typeof s==='string' && /^[0-9a-f]{64}$/.test(s)
const maxFacets=4096
const review = reason => ({outcome:'review',reason})

/** Bit-exact coordinate triples for small, generated mm STL fixtures only.
 * Sort facets and canonicalize cyclic vertex starts; preserve winding,
 * coordinate bit patterns and facet multiplicity. Header, normals and
 * attribute words are not geometry. Not a native provider identity scheme.
 */
export function fixtureFacetDigest(bytes) {
  if(!(bytes instanceof Uint8Array)||bytes.byteLength<84)return undefined
  const b=Buffer.from(bytes),count=b.readUInt32LE(80)
  if(!count||count>maxFacets||b.length!==84+count*50)return undefined
  const faces=[]
  for(let i=0;i<count;i++){
    const p=84+i*50+12
    for(let j=0;j<9;j++)if(!Number.isFinite(b.readFloatLE(p+4*j)))return undefined
    const v=[0,12,24].map(n=>b.toString('hex',p+n,p+n+12))
    faces.push([v.join(''),v.slice(1).concat(v[0]).join(''),[v[2],v[0],v[1]].join('')].sort()[0])
  }
  return sha('binary-stl-v1:mm:oriented:exact:'+faces.sort().join(''))
}

function normalizeRoles(roles) {
  if(!Array.isArray(roles)||roles.length>maxFacets)return undefined
  const result=new Map()
  for(const entry of roles){
    if(!isHash(entry?.id)||(entry.role!=='miniature'&&entry.role!=='support')||result.has(entry.id))
      return undefined
    result.set(entry.id,entry.role)
  }
  if(![...result.values()].includes('miniature')||![...result.values()].includes('support'))return undefined
  return [...result].sort(([a],[b])=>a<b?-1:a>b?1:0).map(([id,role])=>({id,role}))
}
const sameProvider=(a,b)=>typeof a?.version==='string'&&a.version.length>0&&a.version===b?.version&&
  isHash(a.sha256)&&a.sha256===b.sha256&&typeof a.blenderVersion==='string'&&a.blenderVersion.length>0&&
  a.blenderVersion===b.blenderVersion&&isHash(a.blenderSHA256)&&a.blenderSHA256===b.blenderSHA256
const fresh=(until,now)=>Number.isSafeInteger(until)&&Number.isSafeInteger(now)&&now>=0&&now<until
const stillQualified=(r,c)=>r.policy===SYNTHETIC_POLICY&&fresh(r.validUntilMs,c.now())
const sameSelection=(c,selection)=>typeof selection==='string'&&selection.length>0&&c.currentSelection()===selection

/** Exact admission for an explicitly injected, generated fixture only. The
 * context's inspect/convert/save callbacks are test doubles, not user input.
 * The only "save" is a test callback; no file picker, IPC or filesystem write.
 */
export async function syntheticFastPath(request,context) {
  if(context?.kind!=='synthetic-fixture-only')return review('not-synthetic')
  if(context.signal?.aborted)return {outcome:'cancelled'}
  const selection=request?.selection
  if(!sameSelection(context,selection))return review('selection-changed')
  const receipt=structuredClone(context.receipt)
  if(!receipt||!stillQualified(receipt,context))return review('stale-qualification')
  if(!(request?.source instanceof Uint8Array)||request.source.byteLength>84+maxFacets*50)
    return review('source-mismatch')
  const original=Buffer.from(request.source)
  if(!isHash(receipt.sourceSHA256)||sha(original)!==receipt.sourceSHA256)return review('source-mismatch')
  const expectedRoles=normalizeRoles(receipt.roles)
  if(!expectedRoles)return review('roles-mismatch')
  const inspected=await context.inspect(Buffer.from(original))
  if(context.signal?.aborted)return {outcome:'cancelled'}
  if(!sameSelection(context,selection))return review('selection-changed')
  if(!stillQualified(receipt,context))return review('stale-qualification')
  if(!sameProvider(receipt.provider,inspected?.provider))return review('provider-mismatch')
  if(JSON.stringify(expectedRoles)!==JSON.stringify(normalizeRoles(inspected?.roles)))return review('roles-mismatch')
  const before=fixtureFacetDigest(inspected?.miniature)
  if(!before||before!==receipt.sculptureSHA256)return review('inspection-geometry-mismatch')
  const converted=await context.convert(Buffer.from(original),{
    policy:SYNTHETIC_POLICY, roles:structuredClone(expectedRoles), sourceSHA256:receipt.sourceSHA256,
  })
  if(context.signal?.aborted)return {outcome:'cancelled'}
  if(!sameSelection(context,selection))return review('selection-changed')
  if(!stillQualified(receipt,context))return review('stale-qualification')
  if(!sameProvider(receipt.provider,converted?.provider))return review('provider-mismatch')
  if(fixtureFacetDigest(converted?.miniature)!==before)return review('output-geometry-mismatch')
  if(!fixtureFacetDigest(converted?.supports))return review('missing-authored-supports')
  await context.save({miniature:Buffer.from(converted.miniature),supports:Buffer.from(converted.supports)})
  return {outcome:'fixture-saved'}
}
