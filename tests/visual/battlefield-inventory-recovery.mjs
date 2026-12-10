// Production UI, synthetic faults restricted to the inventory-text worker; mesh worker remains real.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {unzipSync} from 'fflate'
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright')
const url=new URL(process.argv[2]);assert(['localhost','127.0.0.1'].includes(url.hostname))
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']})
try{
 const p=await browser.newPage({viewport:{width:1440,height:900}});p.setDefaultTimeout(120000)
 await p.addInitScript(()=>{
   window.failure='delivery';window.displayPosts=0;window.historyWorkers=[];window.deadlines=[]
   const W=window.Worker,nativeTimer=window.setTimeout.bind(window)
   window.setTimeout=(cb,delay,...args)=>{if(delay===120000)window.deadlines.push(cb);return nativeTimer(cb,delay,...args)}
   window.Worker=class extends W{
     constructor(url,opts){super(url,opts);this.isDisplay=String(url).includes('inventoryDisplay.worker');if(this.isDisplay)window.historyWorkers.push(this)}
     postMessage(...args){
       if(this.isDisplay){window.displayPosts++
         if(window.failure==='delivery'){queueMicrotask(()=>this.dispatchEvent(new MessageEvent('messageerror')));return}
         if(window.failure==='hang')return
       }
       return super.postMessage(...args)
     }
   }
 })
 await p.goto(new URL('src/battlefield/index.html',url).href)
 const list=p.locator('#inventory'),retry=p.getByRole('button',{name:'Retry display inventory'}),cells=p.locator('#grid button')
 const download=async id=>{const [d]=await Promise.all([p.waitForEvent('download'),p.locator(id).click()]);return readFile(await d.path())}
 await p.locator('#example').click();await retry.waitFor();assert.equal(await list.getAttribute('aria-busy'),'false')
 const baseline=await download('#save'),parts=unzipSync(await download('#export3d'));assert.equal(Object.keys(parts).filter(n=>n.endsWith('.stl')).length,6)
 await cells.first().click();await cells.first().press('ArrowRight');assert.equal(await p.evaluate(()=>window.displayPosts),1)
 await p.evaluate(()=>window.failure='hang');await retry.click();await p.getByText('Updating print inventory…',{exact:true}).waitFor()
 await p.evaluate(()=>{window.deadlines.at(-1)()});await retry.waitFor();assert.equal(await p.evaluate(()=>window.displayPosts),2)
 await p.evaluate(()=>window.historyWorkers[1].dispatchEvent(new MessageEvent('message',{data:{seq:0,lines:['obsolete']}})))
 assert.equal(await list.getByText('obsolete').count(),0);assert(await retry.isVisible())
 await p.evaluate(()=>window.failure='none');await retry.focus();await retry.press('Enter')
 await list.getByText(/Ochre arches/).first().waitFor();assert.equal(await list.getAttribute('aria-busy'),'false')
 assert.equal(await list.locator('li').count(),6);assert.equal(await retry.count(),0)
 assert.deepEqual(await download('#save'),baseline);assert.deepEqual(unzipSync(await download('#export3d')),parts)
 console.log('Real production board: messageerror -> unavailable; hang -> manually fired production deadline -> unavailable; no automatic retry; keyboard retry -> six correct rows. Save and six STL bodies plus manifest unchanged across faults.')
}finally{await browser.close()}
