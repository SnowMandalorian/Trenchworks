// Serve the full production app on loopback. Test the real exported binary, not a hand-made fixture.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright')
const url=new URL(process.argv[2]);assert(['localhost','127.0.0.1','[::1]'].includes(url.hostname))
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']})
try{
 for(const viewport of [{width:1360,height:900},{width:390,height:844}]){
  const p=await browser.newPage({viewport,acceptDownloads:true})
  p.setDefaultTimeout(60000)
  const errors=[],nonLocal=[]
  p.on('pageerror',e=>errors.push(String(e)));p.on('request',r=>{const u=new URL(r.url());if(/^https?:$/.test(u.protocol)&&u.origin!==url.origin)nonLocal.push(u.origin)})
  await p.goto(url.href)
  const exp=p.getByRole('button',{name:/Export Fused STL/})
  async function exportFile(){const [d]=await Promise.all([p.waitForEvent('download'),exp.click()]);return readFile(await d.path())}
  const file=await exportFile()
  if(viewport.width<600)await p.getByRole('button',{name:'Tile inspector',exact:true}).click()
  const trigger=p.getByRole('button',{name:'Inspect an exported STL'})
  await trigger.focus();await trigger.press('Enter')
  const dlg=p.getByRole('dialog',{name:'Print diagnostics'});await dlg.waitFor()
  const input=dlg.getByLabel('STL to inspect')
  await input.setInputFiles({name:'export.stl',mimeType:'application/octet-stream',buffer:file})
  await dlg.getByText('Analysis completed: export.stl').waitFor()
  assert((await dlg.innerText()).includes(file.readUInt32LE(80).toLocaleString('en-US')))
  const plate=dlg.getByRole('region',{name:'Plate footprint'});await plate.getByRole('combobox').selectOption({label:'100 × 100 mm'})
  assert.match(await plate.getByRole('status').innerText(),/over by 20 mm/)
  assert((await dlg.innerText()).includes('Not measured:'))
  assert(await dlg.evaluate(d=>d.scrollWidth<=d.clientWidth+1))
  await p.keyboard.press('Escape');await dlg.waitFor({state:'hidden'});assert(await trigger.evaluate(b=>b===document.activeElement))
  await trigger.press('Enter');await dlg.getByText('Ready for a local file.').waitFor();assert.equal(await dlg.getByText('Model measurements').count(),0)
  await dlg.getByRole('button',{name:'Close',exact:true}).click()
  if(viewport.width<600)await p.getByRole('button',{name:'Tile inspector',exact:true}).click()
  assert.deepEqual(await exportFile(),file)
  assert.deepEqual(errors,[]);assert.deepEqual(nonLocal,[]);await p.context().close()
 }
 console.log('PASS production editor, desktop + mobile: actual exported file measured in dialog; bed overflow correct, no physical fit claim, Escape, focus, fresh reopening, unchanged STL and no off-origin requests.')
}finally{await browser.close()}
