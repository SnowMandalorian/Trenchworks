// Compare every decoded pixel in both panels, against the individual full-frame downloads.
import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright')
const url=new URL(process.argv[2]);assert(['127.0.0.1','localhost','[::1]'].includes(url.hostname))
const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']})
try{
const p=await b.newPage({viewport:{width:1280,height:900}});p.setDefaultTimeout(60000);await p.goto(url.href)
async function download(link){const [d]=await Promise.all([p.waitForEvent('download'),link.click()]);return readFile(await d.path())}
const fused=()=>download(p.getByRole('button',{name:/Export Fused STL/}));const original=await fused()
await p.getByRole('button',{name:'Tile Studio',exact:true}).click()
const m=p.getByRole('dialog'),take=m.getByRole('button',{name:'Take snapshot'}),prepare=m.getByRole('button',{name:'Prepare contact sheet'}),sheet=m.getByRole('link',{name:'Save contact sheet PNG'})
await m.getByLabel('Lighting').selectOption('overcast')
for(const [preset,w,h] of [['standard',960,720],['large',1920,1440]]){
 await m.getByLabel('PNG size').selectOption(preset);assert.equal(await sheet.count(),0)
 await take.click();await m.getByRole('slider').focus();await m.getByRole('slider').press('End')
 await prepare.focus(); await prepare.press('Enter');await sheet.waitFor()
 assert(await prepare.evaluate(el=>el===document.activeElement));await p.keyboard.press('Tab');assert(await sheet.evaluate(el=>el===document.activeElement))
 const images=await Promise.all(['Save clay PNG','Save styled PNG','Save contact sheet PNG'].map(name=>m.getByRole('link',{name}).getAttribute('href')))
 const result=await p.evaluate(async([sources,w,h])=>{
  const data=await Promise.all(sources.map(async(src,i)=>{const im=new Image();im.src=src;await im.decode();const canvas=document.createElement('canvas');canvas.width=im.naturalWidth;canvas.height=im.naturalHeight;const c=canvas.getContext('2d');c.drawImage(im,0,0);return c.getImageData(0,0,canvas.width,canvas.height)}))
  if(data.some((im,i)=>im.width!==(i===2?w*2:w)||im.height!==h))return false
  for(let y=0;y<h;y++)for(let side=0;side<2;side++)for(let i=0;i<w*4;i++)if(data[side].data[y*w*4+i]!==data[2].data[(y*w*2+side*w)*4+i])return false
  return true
 },[images,w,h]);assert(result)
 const png=await download(sheet);assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[w*2,h])
 if(preset==='standard'&&process.env.STUDIO_SCREENSHOT)await writeFile(process.env.STUDIO_SCREENSHOT,png)
}
await take.click();assert.equal(await sheet.count(),0)
// Emulate an encoder failure and a late completion after switching lighting.
await p.evaluate(()=>{window.originalEncoder=HTMLCanvasElement.prototype.toBlob;HTMLCanvasElement.prototype.toBlob=function(cb){cb(null)}})
await prepare.click();await m.getByText(/Could not prepare the sheet/).waitFor();assert.equal(await sheet.count(),0);assert(await m.getByRole('link',{name:'Save styled PNG'}).isVisible())
await p.evaluate(()=>{HTMLCanvasElement.prototype.toBlob=function(cb){window.finishSheet=()=>window.originalEncoder.call(this,cb,'image/png')}})
await prepare.click();await p.waitForFunction(()=>typeof window.finishSheet==='function');await m.getByLabel('Lighting').selectOption('moon')
await p.evaluate(()=>window.finishSheet());await take.click();assert.equal(await sheet.count(),0)
await p.keyboard.press('Escape');assert.deepEqual(await fused(),original)
console.log('PASS exact per-pixel 1920×720 and 3840×1440 contacts, keyboard, error, retired capture, individual PNGs, identical fused STL.')
}finally{await b.close()}
