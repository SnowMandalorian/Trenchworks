/** Validates explicit roles and selected edits before sending a staged Advanced job. Geometry is rechecked by the worker. */
export type Bounds = readonly [readonly [number,number,number], readonly [number,number,number]]
export type InspectedPart = Readonly<{ id:string; bounds:Bounds }>
export type AuthoredRoles = Readonly<{ miniature:readonly string[]; supports:readonly string[]; protected:readonly string[] }>
export type AuthoredEdit = Readonly<{ kind:'brace'|'wrap'; parts:readonly string[] }>
export type AuthoredPlan = Readonly<{ sourceSHA256:string; roles:AuthoredRoles; edits:readonly AuthoredEdit[] }>
const idPattern=/^[a-f0-9]{64}$/
export const CLEARANCE_MM=0.5
export function verifyAuthoredPlan(inspected:readonly InspectedPart[], expected:string, proposed:AuthoredPlan) {
 if (!idPattern.test(expected)||expected!==proposed.sourceSHA256) throw Error('Inspect this exact original again before changing its supports.')
 if(inspected.length<3||inspected.length>2048)throw Error('This workflow needs a bounded assembly of separable parts.')
 const byId=new Map(inspected.map(p=>[p.id,p.bounds]))
 const valid=(b:Bounds)=>b.length===2&&b.every(q=>q.length===3&&q.every(v=>Number.isFinite(v)&&Math.abs(v)<=10000))&&b[0].every((x,i)=>x<=b[1][i])
 if(byId.size!==inspected.length||inspected.some(p=>!idPattern.test(p.id)||!valid(p.bounds)))throw Error('The numbered preview parts are not reliable.')
 const {miniature,supports,protected:protectedParts}=proposed.roles
 const all=[...miniature,...supports,...protectedParts]
 if(!miniature.length||!supports.length||all.length!==inspected.length||new Set(all).size!==all.length||!all.every(p=>byId.has(p)))
   throw Error('Assign each part once as sculpt, editable support, or protected support.')
 if(!proposed.edits.length||proposed.edits.length>20)throw Error('Choose one or more bounded edits in the preview.')
 const top=Math.min(...miniature.map(p=>byId.get(p)![0][2]))-CLEARANCE_MM
 const pool=new Set(supports), used=new Set<string>()
 for(const edit of proposed.edits){
   if(!((edit.kind==='brace' && edit.parts.length===2)||(edit.kind==='wrap' && edit.parts.length>=2&&edit.parts.length<=8)))
     throw Error('Brace two towers or wrap up to eight lower support parts at a time.')
   for(const id of edit.parts){
     if(!pool.has(id)||used.has(id))throw Error('Select distinct editable supports. Sculpt, tips and raft cannot be included.')
     const [lo,hi]=byId.get(id)!
     if((edit.kind==='wrap' && hi[2]>=top)||hi[2]-lo[2]<=.2)throw Error('Keep wrap selection below the sculpt and out of the raft.')
     used.add(id)
   }
 }
 return {sculptKeepoutZ:top}
}
