// Serve a production dist on loopback. Mirrors unified.browser.mjs's browser setup.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {unzipSync} from 'fflate'
import {verifyStl} from '../../src/geometry/binaryStl.ts'
const {chromium} = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const url = new URL(process.argv[2])
assert(['127.0.0.1','localhost','[::1]'].includes(url.hostname))
const vertices=[[0,0,0],[1,0,0],[1,1,0],[0,1,0],[0,0,1],[1,0,1],[1,1,1],[0,1,1]]
const ix=[0,2,1,0,3,2,4,5,6,4,6,7,0,1,5,0,5,4,1,2,6,1,6,5,2,3,7,2,7,6,3,0,4,3,4,7]
const cube=Buffer.alloc(84+50*12);cube.writeUInt32LE(12,80)
ix.forEach((v,i)=>vertices[v].forEach((p,k)=>cube.writeFloatLE(p,84+50*Math.floor(i/3)+12+12*(i%3)+4*k)))
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']})
try {
 const page=await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true})
 page.setDefaultTimeout(60000)
 // Hold one genuine worker reply to make an edit-before-delivery deterministic.
 // The error case drives only the UI error branch, not production geometry.
 await page.addInitScript(()=>{
   const Native=window.Worker
   window.Worker=class extends Native {
     constructor(...args){
       super(...args)
       this.addEventListener('message',e=>{
         if(e.data.action!=='export'||!window.nextExportMode)return
         const mode=window.nextExportMode;window.nextExportMode=null
         e.stopImmediatePropagation()
         const deliver=data=>this.dispatchEvent(new MessageEvent('message',{data}))
         if(mode==='hold')window.releaseExport=()=>deliver(e.data)
         else deliver({action:'error',source:'export',revision:e.data.revision,message:'Parts plate could not be packed.'})
       })
     }
   }
 })
 const errors=[], downloads=[];page.on('pageerror',e=>errors.push(String(e)));page.on('download',d=>downloads.push(d))
 await page.goto(url.href)
 const button=name=>page.getByRole('button',{name})
 const status=message=>page.getByRole('status').filter({hasText:message}).waitFor()
 const download=async(name)=>{const [d]=await Promise.all([page.waitForEvent('download'),button(name).click()]);return readFile(await d.path())}
 const fused=/Export Fused STL/, hybrid=/Hybrid Export/
 const verify=(b,shells)=>assert(verifyStl(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength),shells)>0)
 const hint=page.getByText('STL geometry is checked on export. Test physical fit on your printer.')
 await status('Preview ready');assert(await hint.isVisible())
 const baseline=await download(fused);verify(baseline,1)
 await status('Fused STL: one closed shell passed geometry checks. Download started.')
 const files=unzipSync(await download(hybrid));assert.equal(Object.keys(files).length,2)
 for(const name of ['base_04mm.stl','props_02mm.stl']){
   const part=Object.entries(files).find(([k])=>k.endsWith(name));assert(part);verify(part[1],1)
 }
 await status('Hybrid ZIP: base and parts plate passed geometry checks. Download started.')
 await page.evaluate(()=>window.nextExportMode='hold');await button(fused).click()
 await page.waitForFunction(()=>!!window.releaseExport)
 await page.getByLabel('Wall style').selectOption('Corrugated iron')
 const [stale]=await Promise.all([page.waitForEvent('download'),page.evaluate(()=>window.releaseExport())])
 assert.deepEqual(await readFile(await stale.path()),baseline)
 await status('Download started for an earlier version. Current edits haven’t been checked.')
 await page.getByLabel('Wall style').selectOption('Weathered concrete');await status('Preview ready')
 const count=downloads.length
 await page.evaluate(()=>window.nextExportMode='error');await button(hybrid).click()
 await status('Parts plate could not be packed.');assert.equal(downloads.length,count)
 const placed=page.getByLabel('Select placed part')
 await placed.selectOption({index:1});await button('Delete').click()
 const help=page.getByText('Place a part on the tile to enable Hybrid Export.')
 assert(await help.isVisible());assert(await button(hybrid).isDisabled())
 await page.getByLabel('Prop mesh file').setInputFiles({name:'Unplaced cube.stl',mimeType:'application/octet-stream',buffer:cube})
 await button('Add to library').click();await status('Unplaced cube added')
 assert(await help.isVisible());assert(await button(hybrid).isDisabled())
 await page.setViewportSize({width:390,height:844})
 await button('Tile inspector').click()
 await hint.scrollIntoViewIfNeeded();assert(await hint.isVisible());assert(await help.isVisible())
 assert.deepEqual(errors,[])
 console.log('PASS: separate preview/export/physical messaging, checked downloads, exact stale file, failed-export UI, unplaced guidance, mobile inspector.')
}finally{await browser.close()}
