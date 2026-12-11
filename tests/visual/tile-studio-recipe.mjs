// Against a locked production build, optionally save the real Overcast PNG via STUDIO_SCREENSHOT.
import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const url=new URL(process.argv[2]); assert(['localhost','127.0.0.1','[::1]'].includes(url.hostname))
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']})
try {
  const page=await browser.newPage({viewport:{width:1280,height:900}}); page.setDefaultTimeout(60000)
  await page.context().grantPermissions(['clipboard-read','clipboard-write'],{origin:url.origin})
  await page.goto(url.href)
  async function download(control){const [d]=await Promise.all([page.waitForEvent('download'),control.click()]);return readFile(await d.path())}
  const fused=()=>download(page.getByRole('button',{name:/Export Fused STL/}))
  const before=await fused(), trigger=page.getByRole('button',{name:'Tile Studio',exact:true})
  await trigger.click()
  const m=page.getByRole('dialog'),light=m.getByLabel('Lighting'),cam=m.getByLabel('Camera'),size=m.getByLabel('PNG size')
  const take=m.getByRole('button',{name:'Take snapshot'}),save=m.getByRole('link',{name:'Save styled PNG'})
  assert.deepEqual(await Promise.all([light.inputValue(),cam.inputValue(),size.inputValue()]),['ember','isometric','standard'])
  await take.click(); const reference=await download(save)
  // Compare actually decoded RGB channels, not just different PNG metadata.
  async function samples() {
    return m.locator('.ts-picture img').first().evaluate(async img=>{
      await img.decode();const cv=document.createElement('canvas');cv.width=32;cv.height=24
      const c=cv.getContext('2d');c.drawImage(img,0,0,32,24);return [...c.getImageData(0,0,32,24).data]
    })
  }
  const a=await samples();await light.selectOption('overcast');assert.equal(await save.count(),0)
  await take.click();const b=await samples();assert(a.filter((x,i)=>Math.abs(x-b[i])>5).length>100)
  const png=await download(save);assert.notDeepEqual(reference,png);assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[960,720])
  if(process.env.STUDIO_SCREENSHOT)await writeFile(process.env.STUDIO_SCREENSHOT,png)
  await m.locator('summary').click();await m.getByRole('button',{name:'Copy current recipe'}).click()
  const code=await page.evaluate(()=>navigator.clipboard.readText());assert.equal(code,'TW-PHOTO/1:overcast:isometric:standard')
  const field=m.getByLabel('Recipe code'),apply=m.getByRole('button',{name:'Apply recipe'})
  await field.fill('TW-PHOTO/1:overcast:top:unknown');await apply.click()
  assert.equal(await cam.inputValue(),'isometric');assert.equal(await save.count(),1)
  await field.fill('TW-PHOTO/1:moon:top:large');await apply.click();assert.equal(await save.count(),0)
  assert.deepEqual(await Promise.all([light.inputValue(),cam.inputValue(),size.inputValue()]),['moon','top','large'])
  await take.click();const large=await download(save);assert.deepEqual([large.readUInt32BE(16),large.readUInt32BE(20)],[1920,1440])
  await field.fill(code);await apply.click();assert.equal(await save.count(),0);await take.click();assert.deepEqual(await samples(),b)
  await page.keyboard.press('Escape'); await m.waitFor({state:'hidden'});assert(await trigger.evaluate(el=>document.activeElement===el))
  await trigger.press('Enter');assert.equal(await save.count(),0);await page.keyboard.press('Escape')
  assert.deepEqual(await fused(),before)
  console.log('PASS: Overcast changes pixels; restores identical sampled pixels from copied recipe; invalid recipe preserves settings; correct sizes; keyboard reopen clears capture; identical fused STL.')
}finally{await browser.close()}
