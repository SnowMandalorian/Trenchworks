// Exercise a trusted, queued native close delivered AFTER a genuine second opening.
// Both programmatic calls happen in one task, so correctness never depends on a sleep.
import assert from 'node:assert/strict'
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright')
const url=new URL(process.argv[2]);assert(['localhost','127.0.0.1','[::1]'].includes(url.hostname))
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']})
try{
 for(const width of [1360,390]){
  const p=await browser.newPage({viewport:{width,height:900}})
  await p.goto(url.href)
  if(width===390)await p.getByRole('button',{name:'Tile inspector',exact:true}).click()
  const trigger=p.getByRole('button',{name:'Inspect an exported STL'}),dialog=p.getByRole('dialog',{name:'Print diagnostics'}),ready=dialog.getByText('Ready for a local file.')
  await trigger.focus();await p.keyboard.press('Enter');await ready.waitFor()
  await dialog.getByLabel('STL to inspect').setInputFiles({name:'old.stl',mimeType:'application/octet-stream',buffer:Buffer.alloc(84)})
  await dialog.getByRole('alert').waitFor()
  const result=await dialog.evaluate(async d=>{
    const trigger=d.parentElement.querySelector('[aria-haspopup="dialog"]')
    const old=d.querySelector('.tw-print-diagnostics')
    const event=new Promise(resolve=>d.addEventListener('close',e=>resolve({trusted:e.isTrusted,reopened:d.open}),{once:true}))
    d.close();trigger.click()
    const delivery=await event
    // Observe the render after native and React event handlers; this is not a delay between close and reopen.
    await new Promise(resolve=>requestAnimationFrame(resolve))
    return {...delivery,open:d.open,inside:d.contains(document.activeElement),fresh:!!d.querySelector('.tw-print-diagnostics')&&d.querySelector('.tw-print-diagnostics')!==old}
  })
  assert.deepEqual(result,{trusted:true,reopened:true,open:true,inside:true,fresh:true})
  await ready.waitFor();assert.equal(await dialog.getByRole('alert').count(),0)
  for(let trial=0;trial<5;trial++){
    await p.keyboard.press('Escape');await dialog.waitFor({state:'hidden'})
    assert(await trigger.evaluate(t=>document.activeElement===t))
    await p.keyboard.press('Enter');await ready.waitFor()
    assert(await dialog.evaluate(d=>d.open&&d.contains(document.activeElement)))
  }
  // On a genuine final close, the native modal is closed, its panel unmounted and focus restored.
  await dialog.getByRole('button',{name:'Close',exact:true}).click()
  await p.waitForFunction(()=>{const t=document.querySelector('[aria-haspopup="dialog"].rotate-tile'),d=t?.parentElement.querySelector('dialog');return !!d&&!d.open&&!d.querySelector('.tw-print-diagnostics')&&document.activeElement===t})
  console.log('PASS queued trusted close, fresh session, 5 rapid keyboard reopens and final cleanup at',width)
  await p.close()
 }
}finally{await browser.close()}
