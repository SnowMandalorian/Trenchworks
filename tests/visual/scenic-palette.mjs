// Run with node --import tsx against a loopback production build.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {unzipSync} from 'fflate'
import {verifyStl} from '../../src/geometry/binaryStl.ts'
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright')
const url=new URL(process.argv[2])
assert(['127.0.0.1','localhost','[::1]'].includes(url.hostname))
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
try {
 async function editor(){
   const page=await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true})
   page.setDefaultTimeout(60000)
   await page.goto(url.href)
   await page.getByRole('button',{name:/Export Fused STL/}).waitFor()
   return page
 }
 let p=await editor()
 const btn=name=>p.getByRole('button',{name,exact:typeof name==='string'})
 async function download(name){
   const [item]=await Promise.all([p.waitForEvent('download'),btn(name).click()])
   return readFile(await item.path())
 }
 const errors=[]
 p.on('pageerror',e=>errors.push(String(e)))
 // Failure while opening a second sample must retain the previously staged file.
 await btn('Cable reel · 14 mm').click();await p.getByText('Cable reel.stl',{exact:true}).waitFor()
 await p.evaluate(()=>{
   const saved=window.fetch
   window.fetch=async (...args)=>{if(String(args[0]).startsWith('data:')){window.fetch=saved;throw Error('fixture read failure')}return saved(...args)}
 })
 await btn('Survey cairn · 16 mm').click()
 await p.getByRole('alert').filter({hasText:'Could not open this sample'}).waitFor()
 await p.getByText('Cable reel.stl',{exact:true}).waitFor()
 for(const [name,size] of [['Cable reel',14],['Survey cairn',16]]){
   await btn(name+' · '+size+' mm').click()
   await p.getByText(name+'.stl',{exact:true}).waitFor()
   assert.equal(await p.getByLabel('Longest dimension (mm)').inputValue(),String(size))
   await btn('Add to library').click()
   await p.getByRole('status').filter({hasText:name+' added'}).waitFor()
   const card=btn(new RegExp('^'+name+'(?! ·)'))
   if(await card.getAttribute('aria-pressed')!=='true')await card.click()
   await btn('Auto-place part').click()
 }
 const saved=await download('Save project'), data=JSON.parse(saved)
 assert.deepEqual(data.assets.map(a=>a.def.label).sort(),['Cable reel','Survey cairn'])
 assert(data.assets.every(a=>data.tile.props.some(p=>p.kind===a.kind)))
 const zip=()=>download(/Hybrid Export/).then(unzipSync)
 const parts=await zip()
 await p.context().close();p=await editor();p.on('pageerror',e=>errors.push(String(e)))
 p.once('dialog',d=>d.accept())
 const [chooser]=await Promise.all([p.waitForEvent('filechooser'),btn(/Open project/).click()])
 await chooser.setFiles({name:'scenery.trenchworks.json',mimeType:'application/json',buffer:saved})
 await p.getByRole('status').filter({hasText:'Project opened'}).waitFor()
 assert.deepEqual(await download('Save project'),saved)
 assert.deepEqual(await zip(),parts)
 const files=Object.entries(parts).filter(([name])=>name.endsWith('.stl'))
 assert.equal(files.length,2)
 for(const [name,bytes] of files) {
   const shells=name.includes('props_02')?data.tile.props.length:1
   assert(verifyStl(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),shells)>10)
 }
 assert.deepEqual(errors,[])
 console.log('PASS: editor loads original packed samples, recovers from failure, places both, round-trips assets and placements, exports identical manifold hybrid geometry after reopen.')
}finally{await browser.close()}
