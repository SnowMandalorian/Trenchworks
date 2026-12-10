// Production board. Arrow navigation is additive: all squares remain native tab stops.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright')
const url=new URL(process.argv[2]);assert(['127.0.0.1','localhost','[::1]'].includes(url.hostname))
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']})
try{
 for(const width of [1440,390]){
  const p=await browser.newPage({viewport:{width,height:900},hasTouch:width===390,isMobile:width===390})
  const errors=[];p.on('pageerror',e=>errors.push(String(e)))
  await p.goto(new URL('src/battlefield/index.html',url).href)
  await p.locator('#example').click()
  const cells=p.locator('#grid button'),at=n=>cells.nth(n)
  const count=()=>p.locator('#grid .filled').count()
  const save=async()=>{const [d]=await Promise.all([p.waitForEvent('download'),p.locator('#save').click()]);return readFile(await d.path())}
  const on=async n=>assert(await at(n).evaluate(b=>b===document.activeElement && b.matches(':focus-visible') && getComputedStyle(b).outlineStyle!=='none'))
  assert.equal(await cells.count(),64);assert(await cells.evaluateAll(ns=>ns.every(n=>!n.disabled&&n.tabIndex===0)))
  await at(0).focus();await p.keyboard.press('Enter');assert.equal(await count(),6);assert.equal(await at(0).getAttribute('aria-pressed'),'true')
  const before=await save();await at(0).focus()
  for(const [key,n] of [['ArrowLeft',0],['ArrowUp',0],['ArrowRight',1],['ArrowDown',9],['ArrowUp',1],['ArrowLeft',0],['Tab',1],['Shift+Tab',0]]){
   await p.keyboard.press(key);await on(n)
  }
  await at(7).focus();await p.keyboard.press('ArrowRight');await on(7)
  await at(56).focus();await p.keyboard.press('ArrowLeft');await on(56);await p.keyboard.press('ArrowDown');await on(56)
  await at(63).focus();await p.keyboard.press('ArrowRight');await on(63);await p.keyboard.press('ArrowDown');await on(63)
  assert.equal(await at(0).getAttribute('aria-pressed'),'true');assert.equal(await count(),6)
  assert.deepEqual(await save(),before)
  const seed=p.locator('#artseed');await seed.fill('13');await seed.press('ArrowUp')
  assert.equal(await seed.inputValue(),'14');assert(await seed.evaluate(x=>x===document.activeElement));assert.deepEqual(await save(),before)
  await at(63).focus();await p.keyboard.press('Space');assert.equal(await count(),7);assert.equal(await at(63).getAttribute('aria-pressed'),'true')
  await on(63);await p.keyboard.press('ArrowLeft');await on(62);await p.keyboard.press('Enter');assert.equal(await count(),8);await on(62)
  assert.deepEqual(errors,[]);await p.close()
  console.log(width+': native activation/tab/number input, occupied + empty focus, all four edges, visible focus, exact saved bytes.')
 }
}finally{await browser.close()}
