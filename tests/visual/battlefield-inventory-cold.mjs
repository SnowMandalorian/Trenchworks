// Pair pristine and candidate production builds. Two RAFs mark a rendering opportunity,
// not guaranteed physical screen scanout. No fixed timing threshold.
import assert from 'node:assert/strict'
import {ironFrontier,inventory,printLine} from '../../src/battlefield/frontier.ts'
import {saveBoard} from '../../src/battlefield/model.ts'
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright')
const urls=process.argv.slice(2).map(u=>new URL(u));assert.equal(urls.length,2);assert(urls.every(u=>['127.0.0.1','localhost'].includes(u.hostname)))
const b=ironFrontier();b.cards=b.cards.slice(0,1)
const positions=new Float32Array(786432);positions.set([-1,-1,0,1,-1,0,0,1,0,0,0,1])
b.sources[0].project.assets.push({kind:'import-A',def:{label:'Tetrahedron',allowedZones:['BERM_TOP'],width:2,depth:2,height:1,embedDepthMm:.6,allowRotate90:true},item:{positions,indices:new Uint32Array([0,2,1,0,1,3,1,2,3,2,0,3]),groups:[{start:0,count:12,finish:'crate'}]}})
const buffer=Buffer.from(saveBoard(b)),orig=inventory(b).map(g=>printLine(b,g))
const nxt=structuredClone(b);nxt.cards[0].turn=3;const expected=inventory(nxt).map(g=>printLine(nxt,g))
const withPlaced=structuredClone(nxt);withPlaced.cards.push({col:1,row:0,key:nxt.sources[0].key,turn:0})
const afterPlace=inventory(withPlaced).map(g=>printLine(withPlaced,g))
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']})
try{
 for(const [i,url] of urls.entries()){
 const page=await browser.newPage({viewport:{width:1440,height:900}});page.setDefaultTimeout(120000)
 await page.goto(new URL('src/battlefield/index.html',url).href)
 // Capture the open input's change event before production handlers run, excluding transport.
 await page.evaluate(()=>document.querySelector('#open').addEventListener('change',()=>{window.openStart=performance.now()},{capture:true,once:true}))
 await page.locator('#open').setInputFiles({name:'board.json',mimeType:'application/json',buffer})
 await page.waitForFunction(()=>document.querySelector('#message').textContent==='Board opened.')
 await page.waitForFunction(expected=>JSON.stringify([...document.querySelectorAll('#inventory li')].map(n=>n.textContent))===JSON.stringify(expected),orig)
 const openThroughValid=await page.evaluate(()=>performance.now()-window.openStart)
 await page.locator('#grid button').first().click()
 const runs=await page.evaluate(async({expected,afterPlace,candidate})=>{
  const list=document.querySelector('#inventory'),read=()=>[...list.children].map(n=>n.textContent)
  const run=async(fn,goal)=>{
   let valid;const start=performance.now()
   const check=()=>{if(valid===undefined&&JSON.stringify(read())===JSON.stringify(goal))valid=performance.now()-start}
   const obs=new MutationObserver(check);obs.observe(list,{childList:true,subtree:true});fn()
   const handler=performance.now()-start,pending=list.getAttribute('aria-busy')==='true',initial=read();check()
   const frame=await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(performance.now()-start))))
   const end=performance.now()+30000
   while(valid===undefined&&performance.now()<end){check();await new Promise(r=>setTimeout(r,4))}
   obs.disconnect();if(valid===undefined)throw Error('No current inventory')
   if(candidate&&(!pending||initial.length!==1||initial[0]!=='Updating print inventory…'))throw Error('Stale or absent pending signal')
   return {handler,frameOpportunity:frame,valid,pending}
  }
  const rotation=await run(()=>document.querySelector('#rotate').click(),expected)
  const cell=document.querySelectorAll('#grid button')[1]
  const placement=await run(()=>cell.click(),afterPlace)
  const newCell=document.querySelectorAll('#grid button')[1]
  if(newCell!==document.activeElement||newCell.getAttribute('aria-pressed')!=='true')throw Error('Lost selected-square focus')
  document.querySelector('#remove').click();document.querySelector('#grid button').click()
  return {rotation,placement}

 },{expected,afterPlace,candidate:i===1})
 console.log(url.port,buffer.length,JSON.stringify({openThroughValid,coldActions:runs}))
 if(i===1){
   // A pending cold job, multiple rotations, then a library reset: immediately erase the
   // old lines, show only newest output, and ignore obsolete callbacks.
   await page.evaluate(()=>{const list=document.querySelector('#inventory');window.states=[]
    new MutationObserver(()=>window.states.push({busy:list.getAttribute('aria-busy'),text:list.textContent})).observe(list,{childList:true})
    document.querySelector('#rotate').click();document.querySelector('#rotate').click();document.querySelector('#rotate').click()
   })
   await page.waitForFunction(goal=>document.querySelector('#inventory').getAttribute('aria-busy')==='false'&&document.querySelector('#inventory').textContent===goal,orig.join(''))
   const seen=await page.evaluate(()=>window.states.filter(x=>x.busy==='false').map(x=>x.text))
   assert(seen.every(t=>t===orig.join('')))
   page.on('dialog',d=>d.accept())
   await page.evaluate(()=>{document.querySelector('#rotate').click();document.querySelector('#outskirts').click()})
   await page.waitForFunction(()=>document.querySelector('#inventory').getAttribute('aria-busy')==='false'&&document.querySelector('#inventory').textContent.includes('Ochre heath'))
   console.log('Burst and source-reset checks passed; no intermediate stale ready output.')
 }
 await page.close()
 }
}finally{await browser.close()}
