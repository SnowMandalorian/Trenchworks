// Import via the real editor; no palette registration or production code changes.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {unzipSync} from 'fflate'
import {verifyStl} from '../../src/geometry/binaryStl.ts'
const url=new URL(process.argv[2]);assert(['127.0.0.1','localhost'].includes(url.hostname))
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright'),buffer=await readFile(new URL('../../examples/orchard-cargo/orchard-skid.stl',import.meta.url))
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']})
try{
 const p=await browser.newPage({viewport:{width:1440,height:900}});p.setDefaultTimeout(60000);const errors=[];p.on('pageerror',e=>errors.push(String(e)))
 await p.goto(url.href);const btn=name=>p.getByRole('button',{name,exact:typeof name==='string'})
 const download=async name=>{const pending=p.waitForEvent('download',{timeout:20000});await btn(name).click()
 const d=await pending.catch(async e=>{console.error('No download',String(name),await p.getByRole('status').allTextContents());throw e});return readFile(await d.path())}
 const fuse=()=>download(/Export Fused STL/),hybrid=async()=>unzipSync(await download(/Hybrid Export/)),save=()=>download('Save project')
 const original=await fuse(),initialHybrid=await hybrid()
 const importAt=async(name,size)=>{await p.getByLabel('Prop mesh file').setInputFiles({name:name+'.stl',mimeType:'application/octet-stream',buffer});await p.getByLabel('Longest dimension (mm)').fill(String(size));await btn('Add to library').click();await p.getByRole('status').filter({hasText:name+' added'}).waitFor();const card=btn(new RegExp('^'+name));if(await card.getAttribute('aria-pressed')!=='true')await card.click()}
 await importAt('Oversize orchard',48);console.log('Oversize imported');const warn=p.getByTestId('prop-fit-warning');await warn.waitFor();assert.match(await warn.innerText(),/no open snap position/i)
 assert.deepEqual(await fuse(),original);assert.deepEqual(await hybrid(),initialHybrid)
 await p.reload();await importAt('Orchard skid',14);console.log('Stock imported');assert.equal(await warn.count(),0)
 await btn('Auto-place part').click();const saved=await save(),project=JSON.parse(saved)
 assert.equal(project.assets.length,1);assert(project.tile.props.some(x=>x.kind===project.assets[0].kind))
 console.log('Stock placed',project.tile.props.length);const fused=await fuse(),parts=await hybrid();assert.notDeepEqual(fused,original)
 const ab=b=>b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)
 const facets=verifyStl(ab(fused),1),split={}
 for(const [name,bytes] of Object.entries(parts))if(name.endsWith('.stl'))split[name]=verifyStl(ab(bytes),name.includes('props_')?project.tile.props.length:1)
 assert.equal(Object.keys(split).length,2)
 await p.reload();p.once('dialog',d=>d.accept());const [fc]=await Promise.all([p.waitForEvent('filechooser'),btn(/Open project/).click()]);await fc.setFiles({name:'cargo.trenchworks.json',mimeType:'application/json',buffer:saved});await p.getByRole('status').filter({hasText:'Project opened'}).waitFor()
 assert.deepEqual(await save(),saved);assert.deepEqual(await fuse(),fused);assert.deepEqual(await hybrid(),parts);assert.deepEqual(errors,[])
 console.log('14 mm actual import, auto-place, save/reopen, byte-identical exports. Fused facets',facets,'split facets',split,'oversized 48 mm guard passed.')
}finally{await browser.close()}
