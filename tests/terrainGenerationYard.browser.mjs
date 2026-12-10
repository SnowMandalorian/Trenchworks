// Production loopback test for editable, shape-specific scenery.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {valid} from '../src/editor/placement.ts'
import {verifyStl} from '../src/geometry/binaryStl.ts'
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright')
const url=new URL(process.argv[2]);assert.ok(['127.0.0.1','localhost','[::1]'].includes(url.hostname))
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']})
try{
 const p=await browser.newPage({viewport:{width:1420,height:960}});p.setDefaultTimeout(60000)
 const errors=[];p.on('pageerror',e=>errors.push(String(e)));await p.goto(url.href)
 const btn=name=>p.getByRole('button',{name,exact:typeof name==='string'})
 const download=async b=>{const [d]=await Promise.all([p.waitForEvent('download'),b.click()]);return readFile(await d.path())}
 const save=()=>download(btn('Save project')),fuse=()=>download(btn(/Export Fused STL/))
 const shape=p.getByLabel('Tile shape'),preset=p.getByLabel('Scenery preset'),seed=p.getByLabel('Generation seed'),apply=btn('Apply generated scenery')
 await p.getByText('Generate terrain',{exact:true}).click()
 assert.deepEqual(await preset.locator('option').allTextContents(),['Grimdark Industrial','Forgotten Battlefield'])
 await preset.selectOption('forgotten-battlefield')
 await shape.selectOption('90° Corner');assert(await apply.isDisabled());assert(await preset.isDisabled())
 await shape.selectOption('No Man’s Land')
 assert.deepEqual(await preset.locator('option').allTextContents(),['Salvage Yard'])
 const baseline=await save(),oldStl=await fuse(),old=JSON.parse(baseline)
 for(const s of ['','-1','1.5','4294967296']){await seed.fill(s);assert(await apply.isDisabled())}
 await seed.fill('55');await p.getByLabel(/Scenery density/).fill('100')
 assert.deepEqual(await save(),baseline)
 await apply.click();const saved=await save(),stl=await fuse(),next=JSON.parse(saved)
 assert.equal(next.tile.shape,'No Man’s Land');assert.deepEqual(next.assets,old.assets)
 for(const [k,v] of Object.entries(old.tile))if(!['props','seed','wear','theme'].includes(k))assert.deepEqual(next.tile[k],v)
 assert.equal(next.tile.props.length,7);assert(next.tile.props.every(q=>valid(next.tile,q.kind,q,q.id)))
 const facets=verifyStl(stl.buffer.slice(stl.byteOffset,stl.byteOffset+stl.length),1)
 assert(facets>500);assert.notDeepEqual(stl,oldStl)
 await btn('Undo').click();assert.deepEqual(await save(),baseline);assert.deepEqual(await fuse(),oldStl)
 await apply.click();assert.deepEqual(await save(),saved);assert.deepEqual(await fuse(),stl)
 await p.reload()
 p.once('dialog',d=>d.accept());const [fc]=await Promise.all([p.waitForEvent('filechooser'),btn(/Open project/).click()])
 await fc.setFiles({name:'yard.trenchworks.json',mimeType:'application/json',buffer:saved})
 await p.getByRole('status').filter({hasText:'Project opened'}).waitFor()
 assert.deepEqual(await save(),saved);assert.deepEqual(await fuse(),stl);assert.deepEqual(errors,[])
 console.log('Stock Salvage Yard: seven legal placements; one closed fused shell,' ,facets,'facets. Undo, repetition, and fresh reopen were byte-identical.')
}finally{await browser.close()}
