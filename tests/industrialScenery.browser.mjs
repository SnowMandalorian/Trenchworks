import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {unzipSync} from 'fflate'
import {verifyStl} from '../src/geometry/binaryStl.ts'
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright')
const url=new URL(process.argv[2]);assert(['127.0.0.1','localhost','[::1]'].includes(url.hostname))
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
try{
 const p=await browser.newPage({acceptDownloads:true,viewport:{width:1440,height:960}});p.setDefaultTimeout(60000)
 const errors=[];p.on('pageerror',e=>errors.push(String(e)))
 await p.goto(url.href)
 const button=(name)=>p.getByRole('button',{name})
 async function download(name){
   const [file]=await Promise.all([p.waitForEvent('download'),button(name).click()])
   return readFile(await file.path())
 }
 for(const [kind,size] of [['louver-box',16],['kiln-stack',14]]){
   await p.getByLabel('Prop mesh file').setInputFiles(fileURLToPath(new URL('../examples/industrial-scenery/'+kind+'.stl',import.meta.url)))
   await p.getByLabel('Longest dimension (mm)').fill(String(size));await button('Add to library').click()
   await p.getByRole('status').filter({hasText:kind+' added'}).waitFor()
   const card=button(new RegExp(kind))
   if(await card.getAttribute('aria-pressed')!=='true')await card.click()
   await button('Auto-place part').click()
 }
 const project=JSON.parse(await download('Save project'))
 assert.deepEqual(project.assets.map(a=>a.def.label).sort(),['kiln-stack','louver-box'])
 assert(project.assets.every(a=>project.tile.props.some(p=>p.kind===a.kind)))
 const hybrid=unzipSync(await download(/Hybrid Export/))
 const stls=Object.entries(hybrid).filter(([name])=>name.endsWith('.stl'))
 assert.equal(stls.length,2)
 for(const [name,buf] of stls) assert(verifyStl(buf.buffer.slice(buf.byteOffset,buf.byteOffset+buf.byteLength),name.includes('props_02')?project.tile.props.length:1)>30)
 assert.deepEqual(errors,[])
 console.log('PASS: both industrial examples imported, placed, saved and hybrid-exported in the production editor.')
}finally{await browser.close()}
