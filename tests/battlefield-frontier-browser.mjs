// Actual production browser test. Optional env overrides: documented in src/battlefield/README.md.
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import {unzipSync} from 'fflate'
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright')
const b=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,headless:true,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']})
try{
 const home=await b.newPage({viewport:{width:1100,height:820}}),errors=[]
 await home.goto(process.env.TRENCHWORKS_URL||'http://127.0.0.1:4198/')
 await home.getByRole('button',{name:'Workspaces'}).click();const pop=home.waitForEvent('popup');await home.getByRole('link',{name:'Battlefield Designer'}).click();const p=await pop;p.on('pageerror',e=>errors.push(String(e)))
 await p.locator('#example').click();assert.match(await p.locator('#report').innerText(),/^7 seams compared. No digital/)
 const save=p.waitForEvent('download');await p.locator('#save').click();const saved=await fs.readFile(await (await save).path());assert.equal(JSON.parse(saved).cards.length,6)
 await p.locator('#grid button').first().click();await p.locator('#duplicate').click();assert.equal(await p.locator('#grid .filled').count(),7)
 await p.locator('#open').setInputFiles({name:'board.json',mimeType:'application/json',buffer:saved});await p.getByText('Board opened.',{exact:true}).waitFor();assert.equal(await p.locator('#grid .filled').count(),6)
 await p.locator('#view3d').click();await p.waitForFunction(()=>/Rendered|Could not finish/.test(document.querySelector('#meshstatus').textContent),{},{timeout:240000});assert.match(await p.locator('#meshstatus').innerText(),/Rendered 6 actual/)
 const colors=await p.locator('#scene canvas').evaluate(canvas=>{const c=document.createElement('canvas');c.width=160;c.height=100;const ctx=c.getContext('2d');ctx.drawImage(canvas,0,0,160,100);const data=ctx.getImageData(0,0,160,100).data;return new Set(Array.from({length:16000},(_,i)=>data[i*4]+','+data[i*4+1]+','+data[i*4+2])).size});assert.ok(colors>10,'3D scene must contain rendered elements')
 if(process.env.FRONTIER_SCREENSHOT)await p.locator('#scene').screenshot({path:process.env.FRONTIER_SCREENSHOT})
 const exportEvent=p.waitForEvent('download',{timeout:240000});await p.locator('#export3d').click();const done=await Promise.race([exportEvent,p.getByText(/Could not finish:/).waitFor({timeout:240000}).then(()=>{throw Error('Worker export failed')})])
 const data=unzipSync(await fs.readFile(await done.path()));assert.equal(Object.keys(data).filter(k=>k.endsWith('.stl')).length,6)
 const instructions=new TextDecoder().decode(data['inventory.txt']);assert.match(instructions,/01-tile-x1.stl .*Ochre arches .*180° .*R1C1/);assert.match(instructions,/06-tile-x1.stl .*Ochre arches .*0° .*R2C3/);
 for(const [name,stl] of Object.entries(data))if(name.endsWith('.stl')){const dv=new DataView(stl.buffer,stl.byteOffset,stl.byteLength);assert.ok(dv.getUint32(80,true)>0);assert.equal(stl.length,84+50*dv.getUint32(80,true))}
 assert.deepEqual(errors,[]);console.log('PASS original editor → board, sample, duplicate, save/reopen, six actual 3D meshes ('+colors+' colors), six sorted binary STLs and manifest.')
}finally{await b.close()}
