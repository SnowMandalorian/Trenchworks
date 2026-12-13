// Run from repository root against the isolated production bundle.
import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
import { createReadStream,constants } from 'node:fs'
import { verify } from './verify.mjs'
import { readFile, stat, copyFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { basename } from 'node:path'
const {chromium}=process.env.PLAYWRIGHT_MODULE ? await import(process.env.PLAYWRIGHT_MODULE) : createRequire(import.meta.url)('playwright')
const url=new URL(process.env.COL_URL || 'http://127.0.0.1:4441/')
assert(['localhost','127.0.0.1'].includes(url.hostname) && url.protocol==='http:')
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN || undefined})
const page=await browser.newPage()
page.setDefaultTimeout(180000)
const errors=[]
page.on('pageerror',e=>errors.push(e.message))
const session=await browser.newBrowserCDPSession()
let peak=0,sequence=0
// CDP target sampling: worker V8 heap and backing storage, NOT process RSS.
session.on('Target.receivedMessageFromTarget',({message})=>{
  const r=JSON.parse(message).result
  if(r?.usedSize) peak=Math.max(peak,r.usedSize+(r.backingStorageSize||0))
})
page.on('worker',async worker=>{
  try {
    const {targetInfos}=await session.send('Target.getTargets')
    const w=targetInfos.find(t=>t.type==='worker'&&t.url===worker.url())
    if(!w)return
    const {sessionId}=await session.send('Target.attachToTarget',{targetId:w.targetId,flatten:false})
    const timer=setInterval(()=>session.send('Target.sendMessageToTarget',{sessionId,
      message:JSON.stringify({id:++sequence,method:'Runtime.getHeapUsage'})}).catch(()=>clearInterval(timer)),50)
    worker.on('close',()=>clearInterval(timer))
  } catch { /* worker may finish first */ }
})
async function digest(file) {
  const hash=createHash('sha256')
  for await(const b of createReadStream(file)) hash.update(b)
  return hash.digest('hex')
}
const fixture='examples/iron-foundry/ruin-and-pier.stl'
const tool='examples/scenic-props/cable-reel.stl'
const matrix=[1,0,0,1,0,1,0,2,0,0,1,3,0,0,0,1]
const affine={op:'transform',matrix}
const clip={op:'cut',normal:[0,0,1],point:[0,0,3.25]}
const component={op:'component',index:0}
const crop={op:'crop',min:[-12,-18,-1],max:[8,40,24]}
async function test(file,ops,{expectedError,submittedHash,cancel=false,cutter,saveAs,expectNonManifold=false}={}) {
  await page.locator('#source').setInputFiles(file)
  if(cutter) await page.locator('#tool').setInputFiles(cutter)
  const recipe={version:1,sourceSha256:submittedHash??(typeof file==='string'?await digest(file):undefined),operations:ops}
  await page.fill('#recipe',JSON.stringify(recipe))
  peak=0
  const start=performance.now()
  await page.click('#run')
  if(cancel) await page.keyboard.press('Escape')
  await page.waitForFunction(()=>!document.getElementById('run').disabled)
  const wallMs=performance.now()-start,workerSampleBytes=peak||null
  const status=await page.innerText('#status')
  if(expectNonManifold) {
    assert.match(status,/^Failed: .*not.?manifold/i)
    for(const id of ['out','json']) {
      assert.equal(await page.locator('#'+id).isVisible(),false)
      assert.equal(await page.locator('#'+id).getAttribute('href'),null)
    }
    assert.equal(await page.innerText('#report'),'')
    assert.equal(await digest(file),recipe.sourceSha256)
    if(cutter) assert.equal(await digest(cutter),ops.find(o=>o.toolSha256)?.toolSha256)
    console.log(JSON.stringify({browser:browser.version(),file:basename(file),wallMs,workerSampleBytes,
      recipe,status,refused:true,sourceRehashed:true,toolRehashed:!!cutter,outputPublished:false}))
    return
  }
  if(cancel || expectedError) {
    assert.match(status,cancel?/^Cancelled/:expectedError)
    assert.equal(await page.locator('#out').isVisible(),false)
    return
  }
  if(!status.startsWith('Working copy ready') && !status.startsWith('Index measured')) throw Error(status)
  const receipt=JSON.parse(await page.innerText('#report'))
  assert.equal(receipt.input.sha256,recipe.sourceSha256)
  if(receipt.mode==='index-only') {
    assert.equal(await page.locator('#out').isVisible(),false)
    assert.equal(receipt.qualification,'inspection-only')
    console.log(JSON.stringify({browser:browser.version(),file:basename(file),wallMs,workerSampleBytes,receipt}))
    return receipt
  }
  assert.equal(receipt.qualification,'unqualified-working-copy')
  const [download]=await Promise.all([page.waitForEvent('download'),page.click('#out')])
  const path=await download.path()
  assert.equal((await stat(path)).size,receipt.result.bytes)
  assert.equal(await digest(path),receipt.result.sha256)
  if(receipt.mode==='indexed-manifold') {
    const readback=await verify(path)
    assert.equal(readback.facets,receipt.result.facets)
    assert.equal(readback.sha256,receipt.result.sha256)
    assert(Math.abs(readback.volumeMm3-receipt.result.volumeMm3)<=Math.max(.01,Math.abs(receipt.result.volumeMm3)*1e-5))
    receipt.serializedCheck=readback
  }
  if(ops.some(o=>o.op==='intersect')) {
    assert.equal(await digest(file),receipt.input.sha256)
    assert.equal(await digest(cutter),receipt.tool.sha256)
    receipt.inputsRehashed=true
  }
  if(saveAs) await copyFile(path,saveAs,constants.COPYFILE_EXCL)
  await download.delete()
  console.log(JSON.stringify({browser:browser.version(),file:basename(file),wallMs,workerSampleBytes,receipt}))
  return receipt
}
try {
  await page.goto(url.href)
  if(process.argv[2]) {
    const input=JSON.parse(await readFile(process.argv[2],'utf8'))
    let failures=0
    for(const item of input) {
      try {await test(item.file,item.operations??[affine],item)}
      catch(e) {failures++;console.log(JSON.stringify({file:basename(item.file),error:e.message,operations:item.operations,failed:true}))}
    }
    if(failures)process.exitCode=1
  } else {
    await page.selectOption('#preset','component')
    assert.equal(JSON.parse(await page.inputValue('#recipe')).operations[0].op,'component')
    const bytes=await readFile(fixture)
    const payload=buffer=>({name:'bad.stl',mimeType:'model/stl',buffer})
    await test(payload(bytes.subarray(1)),[affine],{expectedError:/length/})
    const bad=Buffer.from(bytes); bad.writeFloatLE(NaN,96)
    await test(payload(bad),[affine],{expectedError:/Non-finite/})
    await test(fixture,[affine],{submittedHash:'0'.repeat(64),expectedError:/hash mismatch/})
    await test(fixture,[{...affine,matrix:matrix.map(()=>0)}],{expectedError:/affine/})
    await test(fixture,[{op:'component',index:99}],{expectedError:/No such component/})
    await test(fixture,[component,clip],{cancel:true})
    await test(fixture,[{op:'cut',normal:[0,0,0],point:[0,0,0]}],{expectedError:/plane/})
    await test(fixture,[{op:'crop',min:[0,0,0],max:[0,1,1]}],{expectedError:/crop/})
    const idx=await test(fixture,[{op:'index'}])
    assert.equal(idx.input.vertices,560)
    const r=await test(fixture,[affine])
    assert.equal(r.input.facets,r.result.facets)
    assert.deepEqual(r.result.bounds.min,[-24,-7,3])
    const mirror=await test(fixture,[{...affine,matrix:[-1,...matrix.slice(1)]}])
    assert.deepEqual(mirror.result.bounds.max,[26,11,29])
    const first=await test(fixture,[component,clip])
    assert.equal(first.result.bounds.min[2],3.25)
    assert.equal(first.result.componentFaceCounts[0].length,2)
    const clipped=await test(fixture,[crop])
    assert.equal(clipped.result.bounds.min[0],-12)
    assert.equal(clipped.result.bounds.max[0],8)
    const toolSha256=await digest(tool)
    const plus=await test(fixture,[{op:'union',toolSha256}],{cutter:tool})
    const minus=await test(fixture,[{op:'subtract',toolSha256}],{cutter:tool})
    assert(plus.result.volumeMm3>minus.result.volumeMm3)
    assert.deepEqual(errors,[])
    console.error('PASS: affine, mirror, component + cut, crop, union, subtract; 7 negative cases; Escape + recovery.')
  }
}finally{await browser.close()}
