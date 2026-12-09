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
 const errors=[];page.on('pageerror',error=>errors.push(String(error)))
 await page.goto(url.href)
 const button=name=>page.getByRole('button',{name})
 async function download(name) {
   const [item]=await Promise.all([page.waitForEvent('download'),button(name).click()])
   return readFile(await item.path())
 }
 const fused=()=>download(/Export Fused STL/)
 const hybrid=async()=>unzipSync(await download(/Hybrid Export/))
 const before=await fused(), splitBefore=await hybrid()
 const upload=async(name,size)=>{
   await page.getByLabel('Prop mesh file').setInputFiles({name:name+'.stl',mimeType:'application/octet-stream',buffer:cube})
   await page.getByLabel('Longest dimension (mm)').fill(String(size))
   await button('Add to library').click()
   await button(new RegExp(name)).waitFor()
 }
 const arm=async name=>{
   const card=button(new RegExp(name))
   if(await card.getAttribute('aria-pressed')!=='true') await card.click()
 }
 const warning=page.getByTestId('prop-fit-warning')
 await upload('Large QA cube',24)
 await warning.waitFor()
 assert.match(await warning.innerText(),/Large QA cube/i)
 assert.match(await warning.innerText(),/berm/i)
 assert.match(await warning.innerText(),/12\s*mm/i)
 // This shape has one full, raised top; neither the prop nor its import size changes.
 await page.getByLabel('Tile shape').selectOption('No Man’s Land')
 await warning.waitFor({state:'hidden'})
 await page.getByLabel('Tile shape').selectOption('Straight')
 await warning.waitFor()
 await arm('Large QA cube')
 await warning.waitFor()
 await page.keyboard.press('Escape')
 await warning.waitFor({state:'hidden'})
 await arm('Ammo crates')
 await warning.waitFor({state:'hidden'})
 await upload('Small QA cube',12)
 await arm('Small QA cube')
 assert.equal(await warning.count(),0)
 // Switching shapes can drop
 // incompatible props; reload instead to compare identical starter geometry.
 await page.reload()
 await upload('Large QA cube',24)
 await warning.waitFor()
 await upload('Small QA cube',12)
 await arm('Small QA cube')
 assert.deepEqual(await fused(),before)
 assert.deepEqual(await hybrid(),splitBefore)
 await button('Auto-place part').click()
 await page.waitForFunction(()=>Array.from(document.querySelector('[aria-label="Select placed part"]')?.options||[]).some(o=>o.textContent.includes('Small QA cube')))
 const after=await fused()
 const array=b=>b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)
 assert.notDeepEqual(after,before);assert(verifyStl(array(after))>10)
 const split=await hybrid()
 for(const suffix of ['base_04mm.stl','props_02mm.stl']){
   const entry=Object.entries(split).find(([name])=>name.endsWith(suffix))
   assert(entry,suffix);assert(verifyStl(array(entry[1]),suffix.startsWith('props')?2:1)>10)
 }
 assert.deepEqual(errors,[])
 console.log('PASS: 24 mm guidance, 12 mm placement, live shape/card changes, unchanged unplaced exports, closed placed fused + split meshes.')
}finally{await browser.close()}
