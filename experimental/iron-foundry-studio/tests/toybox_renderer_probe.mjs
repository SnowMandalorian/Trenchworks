// Node-side Playwright fixture adapter. No native provider or real save.
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {syntheticFastPath, fixtureFacetDigest, SYNTHETIC_POLICY} from './toybox_synthetic_fastpath.mjs'
const {observed, fixture, mode}=JSON.parse(readFileSync(0,'utf8'))
const provider={version:'generated Advanced',sha256:'1'.repeat(64),
  blenderVersion:'generated Blender',blenderSHA256:'2'.repeat(64)}
const body=Buffer.from(fixture.body,'base64'), supports=Buffer.from(fixture.supports,'base64')
const selection=observed.selection
const abort=new AbortController()
let current=selection
const source=Buffer.from(observed.bytes)
if(mode==='source')source[0]^=1
const receipt={provider,sourceSHA256:fixture.sourceSHA256,
 roles:fixture.rows.map(p=>({id:p.id,role:p.role==='supports'?'support':p.role})),
 sculptureSHA256:fixtureFacetDigest(body),validUntilMs:mode==='stale'?1:2,policy:SYNTHETIC_POLICY}
let mockSaves=0
const result=await syntheticFastPath({source,selection},{
 kind:'synthetic-fixture-only',receipt,now:()=>1,signal:abort.signal,currentSelection:()=>current,
 inspect:async()=>({roles:mode==='role'?observed.roles.slice(1):observed.roles,provider,miniature:body}),
 convert:async()=>{
   if(mode==='selection')current='different synthetic selection'
   if(mode==='cancel')abort.abort()
   const miniature=Buffer.from(body)
   if(mode==='sculpture')miniature.writeFloatLE(42,96)
   return {provider:{...provider,...(mode==='provider'?{version:'drift'}:{}),
     ...(mode==='blender'?{blenderVersion:'drift'}:{})},
     miniature,supports:mode==='supports'?Buffer.alloc(0):supports}
 },
 save:async()=>{mockSaves++},
})
if(mockSaves!==Number(result.outcome==='fixture-saved'))throw Error('Unexpected mock saves')
if(createHash('sha256').update(Buffer.from(observed.bytes)).digest('hex')!==fixture.sourceSHA256)
 throw Error('Renderer did not supply the generated fixture verbatim')
console.log(JSON.stringify(result))
