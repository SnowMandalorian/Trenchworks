import assert from 'node:assert/strict'
import test from 'node:test'
import {createHash} from 'node:crypto'
import {syntheticFastPath, fixtureFacetDigest, SYNTHETIC_POLICY} from './toybox_synthetic_fastpath.mjs'

const sha = x => createHash('sha256').update(x).digest('hex')
const provider = {version:'Advanced 1.6.1 (fixture)', sha256:'1'.repeat(64),
  blenderVersion:'Blender (fixture)',blenderSHA256:'5'.repeat(64)}
const when = 1_000
const roles = [{id:'2'.repeat(64),role:'miniature'},{id:'3'.repeat(64),role:'support'}]
const stl = (shift=0, reverse=false) => {
  const bytes=Buffer.alloc(184)
  bytes.writeUInt32LE(2,80)
  const coords=[[0,0,0,1,0,0,0,1,0],[0,0,0,0,1,0,0,0,1]]
  for (const [i,facet] of (reverse?coords.reverse():coords).entries()) {
    facet.forEach((v,n)=>bytes.writeFloatLE(v+shift,96+50*i+4*n))
  }
  return bytes
}

function fixture() {
  const source=stl(), before=stl(), after=stl(0,true), log=[]
  const req={source,selection:'fixture-piece-at-revision-1'}
  const receipt={sourceSHA256:sha(source),provider:{...provider},roles:structuredClone(roles),
    sculptureSHA256:fixtureFacetDigest(before),validUntilMs:when+1,policy:SYNTHETIC_POLICY}
  const context={
    kind:'synthetic-fixture-only', now:()=>when, currentSelection:()=>req.selection, signal:new AbortController().signal, receipt,
    async inspect(bytes){log.push('inspect'); assert.deepEqual(bytes,source);return {
      provider:structuredClone(provider),roles:structuredClone(roles),miniature:before }},
    async convert(bytes, ctx){log.push('convert');assert.deepEqual(bytes,source);assert.deepEqual(ctx.roles,roles)
      assert.equal(ctx.policy,SYNTHETIC_POLICY);return {miniature:after,supports:stl(1),provider:structuredClone(provider)}},
    async save(result){log.push('save');assert.deepEqual(result.miniature,after)},
  }
  return {req,receipt,context,log}
}

test('without an explicitly injected fixture context, review remains the only path',async()=>{
  const {req,log}=fixture()
  assert.deepEqual(await syntheticFastPath(req),{outcome:'review',reason:'not-synthetic'})
  assert.deepEqual(log,[])
})
test('changed input bytes need review before inspect, convert, or save',async()=>{
  const {req,context,log}=fixture()
  req.source[0]^=1 // even a non-geometric STL header byte changes the admitted source
  assert.deepEqual(await syntheticFastPath(req,context),{outcome:'review',reason:'source-mismatch'})
  assert.deepEqual(log,[])
})
test('changed or ambiguous roles never convert',async()=>{
  for (const sample of [[{...roles[0],role:'support'},roles[1]],[roles[0],roles[0]], roles.slice(0,1),[{...roles[0],role:'support'},{...roles[1],role:'miniature'}]]) {
    const {req,context,log}=fixture()
    const inspect=context.inspect
    context.inspect=async bytes=>({...await inspect(bytes),roles:sample})
    assert.deepEqual(await syntheticFastPath(req,context),{outcome:'review',reason:'roles-mismatch'})
    assert.deepEqual(log,['inspect'])
  }
})
test('an expired receipt and stale qualification policy need review',async()=>{
  for (const patch of [{validUntilMs:when},{policy:'older'}]) {
    const {req,receipt,context,log}=fixture()
    Object.assign(receipt,patch)
    assert.deepEqual(await syntheticFastPath(req,context),{outcome:'review',reason:'stale-qualification'})
    assert.deepEqual(log,[])
  }
})
test('provider identity drift at inspect and convert cannot save',async()=>{
  {
    const {req,context,log}=fixture()
    const inspect=context.inspect
    context.inspect=async bytes=>({...await inspect(bytes),provider:{...provider,sha256:'4'.repeat(64)}})
    assert.deepEqual(await syntheticFastPath(req,context),{outcome:'review',reason:'provider-mismatch'})
    assert.deepEqual(log,['inspect'])
  }
  {
    const {req,context,log}=fixture()
    const convert=context.convert
    context.convert=async (bytes,opts)=>({...await convert(bytes,opts),provider:{...provider,version:'new version'}})
    assert.deepEqual(await syntheticFastPath(req,context),{outcome:'review',reason:'provider-mismatch'})
    assert.deepEqual(log,['inspect','convert'])
  }
})
test('changed miniature facets or invalid output never save',async()=>{
  {
    const {req,context,log}=fixture()
    const inspect=context.inspect
    context.inspect=async bytes=>({...await inspect(bytes),miniature:stl(0.1)})
    assert.deepEqual(await syntheticFastPath(req,context),{outcome:'review',reason:'inspection-geometry-mismatch'})
    assert.deepEqual(log,['inspect'])
  }
  for (const output of [stl(0.1),Buffer.alloc(184)]) {
    const {req,context,log}=fixture()
    const convert=context.convert
    context.convert=async (bytes,opts)=>({...await convert(bytes,opts),miniature:output})
    assert.deepEqual(await syntheticFastPath(req,context),{outcome:'review',reason:'output-geometry-mismatch'})
    assert.deepEqual(log,['inspect','convert'])
  }
})
test('cancellation or expired evidence after conversion refuses to save',async()=>{
  for (const kind of ['cancel','expire']) {
    const {req,context,log}=fixture()
    const controller=new AbortController()
    context.signal=controller.signal
    const convert=context.convert
    context.convert=async (bytes,opts)=>{
      const result=await convert(bytes,opts)
      if(kind==='cancel')controller.abort()
      else context.now=()=>when+1
      return result
    }
    assert.deepEqual(await syntheticFastPath(req,context),kind==='cancel'?
      {outcome:'cancelled'}:{outcome:'review',reason:'stale-qualification'})
    assert.deepEqual(log,['inspect','convert'])
  }
})
test('exact fixture can inspect, convert, and invoke the mock save once without review',async()=>{
  const {req,context,log}=fixture()
  const original=Buffer.from(req.source)
  assert.deepEqual(await syntheticFastPath(req,context),{outcome:'fixture-saved'})
  assert.deepEqual(log,['inspect','convert','save'])
  assert.deepEqual(req.source,original)
})

test('facet signature ignores file order but preserves winding and multiplicity',()=>{
  const original=stl(), reversed=stl()
  const face=Buffer.from(reversed.subarray(96,132))
  face.copy(reversed,96,0,12)
  face.copy(reversed,108,24,36)
  face.copy(reversed,120,12,24)
  const duplicate=Buffer.from(original)
  original.copy(duplicate,146,96,132)
  assert.equal(fixtureFacetDigest(stl(0,true)),fixtureFacetDigest(original))
  assert.notEqual(fixtureFacetDigest(reversed),fixtureFacetDigest(original))
  assert.notEqual(fixtureFacetDigest(duplicate),fixtureFacetDigest(original))
})

test('a matching sculpture with no valid authored supports cannot save',async()=>{
  const {req,context,log}=fixture()
  const convert=context.convert
  context.convert=async (bytes,opts)=>({...await convert(bytes,opts),supports:Buffer.alloc(84)})
  assert.deepEqual(await syntheticFastPath(req,context),{outcome:'review',reason:'missing-authored-supports'})
  assert.deepEqual(log,['inspect','convert'])
})

test('Blender drift and a changed selection during convert cannot save',async()=>{
  for (const kind of ['blender','selection']) {
    const {req,context,log}=fixture()
    const convert=context.convert
    context.convert=async (bytes,opts)=>{
      const result=await convert(bytes,opts)
      if(kind==='blender')return {...result,provider:{...provider,blenderSHA256:'6'.repeat(64)}}
      context.currentSelection=()=> 'fixture-piece-at-revision-2'
      return result
    }
    assert.deepEqual(await syntheticFastPath(req,context),
      {outcome:'review',reason:kind==='blender'?'provider-mismatch':'selection-changed'})
    assert.deepEqual(log,['inspect','convert'])
  }
})
