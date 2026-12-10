// Serve a production build on loopback; pass its URL as argv[2].
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
const {chromium} = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const url = new URL(process.argv[2])
assert(['127.0.0.1','localhost','[::1]'].includes(url.hostname))
const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']})
try {
  const page = await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:2})
  page.setDefaultTimeout(60000)
  const errors=[]; page.on('pageerror',e=>errors.push(String(e)))
  await page.goto(url.href)
  const trigger=page.getByRole('button',{name:'Tile Studio',exact:true})
  await trigger.focus(); await trigger.press('Enter')
  const modal=page.getByRole('dialog',{name:'Tile Studio'})
  const shot=modal.getByRole('button',{name:'Take snapshot'})
  const size=modal.getByLabel('PNG size')
  const save=modal.getByRole('link',{name:'Save styled PNG'})
  const clay=modal.getByRole('link',{name:'Save clay PNG'})
  async function download(control,w,h) {
    const [d]=await Promise.all([page.waitForEvent('download'),control.click()])
    const bytes=await readFile(await d.path())
    assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a')
    assert.deepEqual([bytes.readUInt32BE(16),bytes.readUInt32BE(20)],[w,h])
    return bytes
  }
  await shot.click();await download(save,960,720)
  await size.selectOption('large')
  assert.equal(await save.count(),0); assert.equal(await clay.count(),0)
  await shot.click()
  const styled=await download(save,1920,1440)
  assert.notDeepEqual(await download(clay,1920,1440),styled)
  const slider=modal.getByRole('slider'); await slider.focus(); await slider.press('End')
  assert.equal(await slider.inputValue(),'100')
  assert.deepEqual(await download(save,1920,1440),styled)
  assert(await modal.evaluate(el=>el.scrollWidth<=el.clientWidth+1))
  await modal.getByLabel('Camera').selectOption('top')
  assert.equal(await save.count(),0)
  await page.keyboard.press('Escape');await modal.waitFor({state:'hidden'})
  assert(await trigger.evaluate(el=>document.activeElement===el))
  assert.deepEqual(errors,[])
  console.log('PASS: mobile 2x DPR; keyboard focus and slider; exact standard and large PNGs; separate clay and styled finishes; stale downloads hidden.')
} finally {await browser.close()}
