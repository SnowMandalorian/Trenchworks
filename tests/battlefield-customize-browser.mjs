import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import {unzipSync} from 'fflate'
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright')
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']})
try{
 const p=await browser.newPage();const errors=[];p.on('pageerror',e=>errors.push(String(e)))
 await p.goto(new URL('src/battlefield/index.html',process.env.TRENCHWORKS_URL||'http://127.0.0.1:4198/').href);await p.locator('#outskirts').click();assert.match(await p.locator('#report').innerText(),/^10 seams compared. No digital/)
 const cell=p.locator('#grid button');await cell.nth(3).click();await p.locator('#duplicate').click()
 await p.locator('#artseed').fill('940');await p.locator('#artwear').fill('0.25');await p.locator('#artwall').selectOption('Weathered concrete');await p.locator('#applyart').click()
 const dl=p.waitForEvent('download');await p.locator('#save').click();const bytes=await fs.readFile(await(await dl).path())
 const doc=JSON.parse(bytes),tile=c=>JSON.parse(doc.sources.find(s=>s.key===c.key).document).tile
 const src=doc.cards.find(c=>c.col===3&&c.row===0),copy=doc.cards.find(c=>c.col===4&&c.row===0)
 assert.equal(tile(src).seed,207);assert.equal(tile(copy).seed,940);assert.equal(copy.turn,src.turn);assert.notEqual(src.key,copy.key)
 await p.locator('#open').setInputFiles({name:'edited.json',mimeType:'application/json',buffer:bytes});await p.getByText('Board opened.',{exact:true}).waitFor();await cell.nth(4).click();assert.equal(await p.locator('#artseed').inputValue(),'940')
 await p.locator('#view3d').click();await p.waitForFunction(()=>/Rendered|Could not finish/.test(document.querySelector('#meshstatus').textContent),{},{timeout:240000});assert.match(await p.locator('#meshstatus').innerText(),/Rendered 9 actual/)
 const downloaded=p.waitForEvent('download',{timeout:240000});await p.locator('#export3d').click();const z=unzipSync(await fs.readFile(await (await downloaded).path()))
 const lines=new TextDecoder().decode(z['inventory.txt']).split('\n'),file=s=>lines.find(l=>l.endsWith(s)).split(' | ')[0]
 assert.notDeepEqual(z[file('R1C4')],z[file('R1C5')]);assert.deepEqual(errors,[]);console.log('Passed Outskirts 10 seams, isolated duplicate edit, durable values, 9 rendered meshes, different worker-generated binary STLs for original and variant.')
}finally{await browser.close()}
