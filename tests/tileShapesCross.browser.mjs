// Against a production build served on loopback; no network or hardware required.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {verifyStl} from '../src/geometry/binaryStl.ts'
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const url=new URL(process.argv[2])
assert(['127.0.0.1','localhost','[::1]'].includes(url.hostname))
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']})
try {
 const page=await browser.newPage({acceptDownloads:true})
 const errors=[]
 page.on('pageerror',error=>errors.push(String(error)))
 page.setDefaultTimeout(90000)
 await page.goto(url.href)
 const selector=page.getByLabel('Tile shape')
 await selector.selectOption('Four-Way Cross')
 const download=async(name)=>{
  const [download]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name}).click()])
  return readFile(await download.path())
 }
 const original=await download(/Export Fused STL/)
 verifyStl(original.buffer.slice(original.byteOffset,original.byteOffset+original.length))
 const save=await download('Save project')
 assert.equal(JSON.parse(save).tile.shape,'Four-Way Cross')
 await selector.selectOption('Straight')
 page.once('dialog',dialog=>dialog.accept())
 const [picker]=await Promise.all([page.waitForEvent('filechooser'),page.getByRole('button',{name:/Open project/}).click()])
 await picker.setFiles({name:'cross.trenchworks.json',mimeType:'application/json',buffer:save})
 await page.waitForFunction(()=>document.querySelector('[aria-label="Tile shape"]')?.value==='Four-Way Cross')
 assert.deepEqual(await download(/Export Fused STL/),original)
 assert.deepEqual(errors,[])
 console.log('Cross selected, fused STL verified, project reopened, re-export byte-identical.')
} finally {await browser.close()}
