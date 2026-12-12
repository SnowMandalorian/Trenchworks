// Compare pristine/candidate production URLs. No timing threshold: report the observed costs.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {unzipSync} from 'fflate'
import {ironFrontier,inventory,printLine} from '../../src/battlefield/frontier.ts'
import {loadBoard,saveBoard} from '../../src/battlefield/model.ts'
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright')
const urls=process.argv.slice(2).map(x=>new URL(x));assert.equal(urls.length,2);assert(urls.every(u=>['localhost','127.0.0.1'].includes(u.hostname)))
const b=ironFrontier(),positions=new Float32Array(786432);positions.set([-1,-1,0,1,-1,0,0,1,0,0,0,1])
b.sources[0].project.assets.push({kind:'import-A',def:{label:'Test tetrahedron',allowedZones:['BERM_TOP'],width:2,depth:2,height:1,embedDepthMm:.6,allowRotate90:true},item:{positions,indices:new Uint32Array([0,2,1,0,1,3,1,2,3,2,0,3]),groups:[{start:0,count:12,finish:'crate'}]}})
const original=Buffer.from(saveBoard(b)),hash=b=>createHash('sha256').update(b).digest('hex')
const small=ironFrontier()
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']})
try{
 async function exercise(url){
 const page=await browser.newPage({viewport:{width:1440,height:900}});page.setDefaultTimeout(120000);page.on('dialog',d=>d.accept())
 await page.goto(new URL('src/battlefield/index.html',url).href)
 const $=id=>page.locator('#'+id),cells=$('grid').getByRole('button')
 const timed=locator=>locator.evaluate(el=>{const start=performance.now();el.click();return performance.now()-start})
 const open=async buf=>{await $('open').setInputFiles({name:'board.json',mimeType:'application/json',buffer:buf});await page.waitForFunction(()=>!document.querySelector('#open').value&&document.querySelector('#message').textContent==='Board opened.')}
 const download=async id=>{const [d]=await Promise.all([page.waitForEvent('download',{timeout:180000}),$(id).click()]);return readFile(await d.path())}
 const exported=async()=>Object.fromEntries(Object.entries(unzipSync(await download('export3d'))).map(([k,v])=>[k,hash(v)]))
 const states=[]
 async function check(label){await page.waitForFunction(()=>document.querySelector('#inventory').getAttribute('aria-busy')!=='true');const bytes=await download('save'),board=loadBoard(bytes.toString()),lines=await $('inventory').locator('li').allTextContents()
 assert.deepEqual(lines,inventory(board).map(g=>printLine(board,g)),label)
 states.push([label,hash(bytes),lines]);return bytes}
 await open(original);assert.deepEqual(await check('large-open'),original)
 const reports={},start=await exported()
 reports.selection=await timed(cells.first());const current=await $('inventory').textContent()
 await cells.first().press('ArrowRight');assert.equal(await $('inventory').textContent(),current)
 reports.rotations=[];for(let i=0;i<4;i++){reports.rotations.push(await timed($('rotate')));await check('rotation-'+i)}
 assert.deepEqual(await download('save'),original)
 reports.duplicate=await timed($('duplicate'));await check('duplicate')
 reports.remove=await timed($('remove'));await check('remove');assert.deepEqual(await download('save'),original)
 await timed(cells.first());await timed($('rotate'));const turned=await exported();assert.notDeepEqual(turned,start)
 await open(Buffer.from(saveBoard(small)));await check('same keys different content')
 await $('example').click();await check('stock iron frontier');await $('outskirts').click();await check('stock outskirts')
 await timed(cells.first());await $('artseed').fill('589');await $('applyart').click();await check('new artwork');await $('applyart').click();await check('no-op artwork')
 const variant=await exported()
 // Same independent import input ID on both pages, otherwise intentionally random UUIDs
 // would make equivalent board JSON differ for reasons unrelated to inventory.
 await page.evaluate(()=>Object.defineProperty(crypto,'randomUUID',{value:()=> '00000000-0000-4000-a000-000000000018'}))
 const project=JSON.parse(saveBoard(small)).sources[0].document;await $('tile').setInputFiles({name:'duplicate-source.json',mimeType:'application/json',buffer:Buffer.from(project)});await page.getByText('Project copied to board library.').waitFor()
 await timed(cells.nth(63));await check('import equal document with different key and label');await timed($('rotate'));await check('rotate imported document')
 console.log(url.port,'board bytes',original.length,'handlers ms',JSON.stringify(reports),'export set SHA256',hash(JSON.stringify([start,turned,variant])))
 await page.close();return {states,start,turned,variant}
 }
 const before=await exercise(urls[0]),after=await exercise(urls[1]);assert.deepEqual(after,before)
 console.log('Exact save digest, displayed printer lines, and hashes of every decompressed STL and manifest match under baseline and candidate.')
}finally{await browser.close()}
