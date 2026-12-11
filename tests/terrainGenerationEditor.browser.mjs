// Run with node --import tsx; point at a production build served on loopback.
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
import {readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {valid} from '../src/editor/placement.ts'
import {binaryStl,verifyStl} from '../src/geometry/binaryStl.ts'
import {buildTile} from '../src/geometry/buildTile.ts'
import {initialTile} from '../src/geometry/profile.ts'
import Module from 'manifold-3d'
const url=new URL(process.argv[2]);assert.ok(['127.0.0.1','localhost','[::1]'].includes(url.hostname))
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']})
try{
 const p=await browser.newPage({viewport:{width:1420,height:960}});p.setDefaultTimeout(60000)
 const errors=[];p.on('pageerror',e=>errors.push(String(e)))
 await p.goto(url.href)
 const btn=name=>p.getByRole('button',{name,exact:true})
 const download=async locator=>{const [d]=await Promise.all([p.waitForEvent('download'),locator.click()]);return readFile(await d.path())}
 const save=()=>download(btn('Save project')),fuse=()=>download(p.getByRole('button',{name:/Export Fused STL/}))
 const baseline=await save(),api=await Module();api.setup()
 const exactDefault=Buffer.from(binaryStl(buildTile(api,initialTile)))
 assert.deepEqual(await fuse(),exactDefault)
 await p.getByText('Generate terrain',{exact:true}).click()
 await p.getByLabel('Generation seed').fill('55');await p.getByLabel(/Scenery density/).fill('100')
 assert.deepEqual(await save(),baseline);assert.deepEqual(await fuse(),exactDefault)
 const apply=btn('Apply generated scenery')
 for(const preset of ['grimdark-industrial','forgotten-battlefield']){
   await p.getByLabel('Scenery preset').selectOption(preset)
   await apply.click();const saved=await save(),t=JSON.parse(saved).tile
   for(const [k,v] of Object.entries(JSON.parse(baseline).tile))if(!['props','seed','wear','theme'].includes(k))assert.deepEqual(t[k],v)
   assert.ok(t.props.length>0&&t.props.every(prop=>valid(t,prop.kind,prop,prop.id)))
   const stl=await fuse();assert.ok(verifyStl(stl.buffer.slice(stl.byteOffset,stl.byteOffset+stl.length))>500)
   await btn('Undo').click();assert.deepEqual(await save(),baseline);assert.deepEqual(await fuse(),exactDefault)
   await apply.click();assert.deepEqual(await save(),saved);assert.deepEqual(await fuse(),stl)
   p.once('dialog',d=>d.accept());const [chooser]=await Promise.all([p.waitForEvent('filechooser'),p.getByRole('button',{name:/Open project/}).click()])
   await chooser.setFiles({name:'scenic.trenchworks.json',mimeType:'application/json',buffer:saved})
   await p.getByRole('status').filter({hasText:'Project opened'}).waitFor()
   assert.deepEqual(await save(),saved);assert.deepEqual(await fuse(),stl)
   // Reload the pristine application for the next independent undo comparison.
   await p.reload();await p.getByText('Generate terrain',{exact:true}).click();await p.getByLabel(/Scenery density/).fill('100')
 }
 await p.getByLabel('Tile shape').selectOption('90° Corner');assert.ok(await apply.isDisabled());assert.deepEqual(errors,[])
 console.log('Both presets preserved structure, generated legal props, exported valid STL, restored exact bytes with Undo, reopened, and repeated.')
}finally{await browser.close()}
