// Run against the production editor; exercise its shipped local-file inspection worker.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright')
const url=new URL(process.argv[2]);assert(['127.0.0.1','localhost','[::1]'].includes(url.hostname))
const vertices=[[0,0,0],[2,0,0],[0,3,0],[0,0,4]]
const faces=[[0,2,1],[0,1,3],[0,3,2],[1,2,3]].map(f=>f.map(i=>vertices[i]))
function stl(triangles){
 const b=Buffer.alloc(84+50*triangles.length);b.writeUInt32LE(triangles.length,80)
 triangles.forEach((t,i)=>t.forEach((p,j)=>p.forEach((n,k)=>b.writeFloatLE(n,96+50*i+12*j+4*k))))
 return b
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']})
try{
 const p=await browser.newPage({viewport:{width:1360,height:900}})
 await p.goto(url.href);const exp=p.getByRole('button',{name:/Export Fused STL/})
 async function exportFile(){const [d]=await Promise.all([p.waitForEvent('download'),exp.click()]);return readFile(await d.path())}
 const before=await exportFile()
 await p.getByRole('button',{name:'Inspect an exported STL'}).click()
 const dlg=p.getByRole('dialog',{name:'Print diagnostics'}),input=dlg.getByLabel('STL to inspect')
 const row=dlg.locator('dt',{hasText:'Geometric volume (estimate)'}).locator('+dd')
 async function inspect(name,buffer){await input.setInputFiles({name,mimeType:'application/octet-stream',buffer});await dlg.getByText('Analysis completed: '+name).waitFor()}
 await inspect('closed.stl',stl(faces));assert.match(await row.innerText(),/^4 mm³.*self-intersections not tested.*Not filament usage or a print guarantee/i)
 await inspect('open.stl',stl(faces.slice(1)));assert.match(await row.innerText(),/^Unknown.*Open/i)
 await inspect('two-shells.stl',stl([...faces,...faces.map(t=>t.map(([x,y,z])=>[x+8,y,z]))]));assert.match(await row.innerText(),/^Unknown.*Multiple shells/i)
 await input.setInputFiles({name:'malformed.stl',mimeType:'application/octet-stream',buffer:Buffer.alloc(84)})
 await dlg.getByRole('alert').filter({hasText:/invalid binary STL triangle table.*Geometric volume: unknown/i}).waitFor();assert.equal(await row.count(),0)
 await dlg.getByRole('button',{name:'Close',exact:true}).click();assert.deepEqual(await exportFile(),before)
 console.log('PASS actual worker UI: 4 mm³ reference, unknown for open and disconnected shells or malformed input, stale estimate removed, exported tile bytes unchanged.')
}finally{await browser.close()}
