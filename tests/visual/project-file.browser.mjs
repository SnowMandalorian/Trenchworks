// Production smoke test: serve dist on loopback and pass its URL as argv[2].
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {unzipSync} from 'fflate'
import {verifyStl} from '../../src/geometry/binaryStl.ts'
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const url=new URL(process.argv[2])
assert(['127.0.0.1','localhost','[::1]'].includes(url.hostname),'test only targets local builds')
const vertices=[[0,0,0],[1,0,0],[1,1,0],[0,1,0],[0,0,1],[1,0,1],[1,1,1],[0,1,1]]
const ix=[0,2,1,0,3,2,4,5,6,4,6,7,0,1,5,0,5,4,1,2,6,1,6,5,2,3,7,2,7,6,3,0,4,3,4,7]
const stl=Buffer.alloc(84+50*12);stl.writeUint32LE(12,80)
ix.forEach((v,i)=>vertices[v].forEach((p,k)=>stl.writeFloatLE(p,84+50*Math.floor(i/3)+12+12*(i%3)+4*k)))
const bin=Buffer.alloc(168)
vertices.flat().forEach((v,i)=>bin.writeFloatLE(v,4*i));ix.forEach((v,i)=>bin.writeUInt16LE(v,96+2*i))
const doc={asset:{version:'2.0'},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0}],meshes:[{primitives:[{attributes:{POSITION:0},indices:1}]}],buffers:[{byteLength:168}],bufferViews:[{buffer:0,byteLength:96},{buffer:0,byteOffset:96,byteLength:72}],accessors:[{bufferView:0,componentType:5126,count:8,type:'VEC3',min:[0,0,0],max:[1,1,1]},{bufferView:1,componentType:5123,count:36,type:'SCALAR'}]}
const raw=Buffer.from(JSON.stringify(doc)),json=Buffer.alloc(Math.ceil(raw.length/4)*4,32);raw.copy(json)
const glb=Buffer.alloc(28+json.length+bin.length)
for(const [i,v] of [[0,0x46546c67],[4,2],[8,glb.length],[12,json.length],[16,0x4e4f534a],[20+json.length,bin.length],[24+json.length,0x004e4942]])glb.writeUInt32LE(v,i)
json.copy(glb,20);bin.copy(glb,28+json.length)
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']})
try {
  const errors=[]
  async function newEditor() {
    const context=await browser.newContext({viewport:{width:1440,height:900},acceptDownloads:true})
    const page=await context.newPage()
    page.setDefaultTimeout(60000);page.on('pageerror',err=>errors.push(String(err)))
    await page.goto(url.href)
    await page.getByRole('button',{name:'Save project'}).waitFor()
    return page
  }
  let page=await newEditor()
  const button=name=>page.getByRole('button',{name})
  const status=text=>page.getByRole('status').filter({hasText:text}).waitFor()
  const download=async(name)=>{
    const [file]=await Promise.all([page.waitForEvent('download'),button(name).click()])
    return readFile(await file.path())
  }
  const fused=()=>download(/Export Fused STL/)
  const hybrid=async()=>unzipSync(await download(/Hybrid Export/))
  const open=async(buffer,accept=true,name='QA.trenchworks.json')=>{
    page.once('dialog',dialog=>accept?dialog.accept():dialog.dismiss())
    const [picker]=await Promise.all([page.waitForEvent('filechooser'),button(/Open project/).click()])
    await picker.setFiles({name,mimeType:'application/json',buffer})
  }
  await page.getByLabel('Wall style').selectOption('Corrugated iron')
  for(const [name,buffer] of [['Project cube.stl',stl],['Spare cube.glb',glb]]) {
    await page.getByLabel('Prop mesh file').setInputFiles({name,mimeType:'application/octet-stream',buffer})
    await page.getByLabel('Longest dimension (mm)').fill('8')
    await button('Add to library').click()
    await status(name.split('.')[0]+' added')
  }
  await button(/Project cube/).click()
  await button('Auto-place part').click()
  const output=await fused(), pairs=await hybrid(), saved=await download('Save project')
  console.log('Captured original editable project, fused STL and hybrid outputs.')
  const project=JSON.parse(saved), prop=project.tile.props.find(p=>p.kind.startsWith('import-'))
  assert(prop);assert.equal(project.assets.length,2)
  assert.equal(project.assets.find(a=>a.kind===prop.kind).def.label,'Project cube')
  assert.equal(project.assets.find(a=>a.kind!==prop.kind).def.label,'Spare cube')
  assert.equal(project.tile.wallStyle,'Corrugated iron')
  assert.equal(Object.keys(pairs).filter(k=>k.endsWith('.stl')).length,2)
  const verify=b=>verifyStl(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength))
  assert(verify(output)>10)
  for(const [name,bytes] of Object.entries(pairs))assert(verifyStl(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),name.includes('props_02')?2:1)>10)

  // A separate context has no access to the original in-memory asset library.
  await page.context().close();page=await newEditor()
  await page.getByLabel('Wall style').selectOption('Weathered concrete')
  await open(saved,false)
  assert.equal(await page.getByLabel('Wall style').inputValue(),'Weathered concrete')
  assert(await button('Undo').isEnabled())
  await open(saved)
  await status('Project opened')
  console.log('Opened editable project in a fresh context.')
  assert.equal(await page.getByLabel('Wall style').inputValue(),'Corrugated iron')
  assert(await button(/Project cube/).isVisible());assert(await button(/Spare cube/).isVisible())
  assert.equal(await page.getByLabel('Select placed part').inputValue(),'')
  assert(!(await button('Undo').isEnabled()));assert(!(await button('Redo').isEnabled()))
  assert.deepEqual(await download('Save project'),saved)
  assert.deepEqual(await fused(),output)
  assert.deepEqual(await hybrid(),pairs)
  // Keep a new edit and a selection to verify rejected Open preserves history too.
  await page.getByLabel('Wall style').selectOption('Timber revetment')
  await page.getByLabel('Select placed part').selectOption(prop.id)
  const edited=await fused()
  const wrong=structuredClone(project);wrong.version=0
  // Deterministic pending read to exercise keyboard/edits during Open.
  await page.evaluate(()=>{
    const text=File.prototype.text
    File.prototype.text=async function(){if(this.name==='pending.json')await new Promise(r=>{window.releaseRead=r});return text.call(this)}
  })
  await open(Buffer.from(JSON.stringify(wrong)),true,'pending.json')
  await status('Checking project')
  assert(await page.locator('main').evaluate(el=>el.inert))
  assert(await page.locator('.mobile-tabs').evaluate(el=>el.inert))
  for(const key of ['Delete','Backspace','Escape','Control+z'])await page.keyboard.press(key)
  await page.evaluate(()=>window.releaseRead())
  await status('Your current project was kept')
  assert.equal(await page.getByLabel('Wall style').inputValue(),'Timber revetment')
  assert.equal(await page.getByLabel('Select placed part').inputValue(),prop.id)
  assert.deepEqual(await fused(),edited)
  // Armed and selected are mutually exclusive in the editor, so test both states.
  const spareCard=button(/Spare cube/)
  await spareCard.click()
  assert.equal(await spareCard.getAttribute('aria-pressed'),'true')
  await open(Buffer.from(JSON.stringify(wrong)),true,'pending.json')
  await status('Checking project')
  await page.keyboard.press('Escape'); await page.keyboard.press('Delete')
  await page.evaluate(()=>window.releaseRead())
  await status('Your current project was kept')
  assert.equal(await spareCard.getAttribute('aria-pressed'),'true')
  assert.equal(await page.getByLabel('Select placed part').inputValue(),'')
  assert(await button('Undo').isEnabled())
  await button('Undo').click();assert.equal(await page.getByLabel('Wall style').inputValue(),'Corrugated iron')
  assert.deepEqual(await fused(),output)
  // Oversize detection must precede File.text(), confirmation and worker dispatch.
  await page.evaluate(()=>{
    const file=new File([new Uint8Array(32*1024*1024+1)],'large.json')
    file.text=async()=>{window.oversizeRead=true;throw Error('unexpected read')}
    const transfer=new DataTransfer();transfer.items.add(file)
    const field=document.querySelector('input[aria-label="Editable project file"]')
    field.files=transfer.files;field.dispatchEvent(new Event('change',{bubbles:true}))
  })
  await status('no larger than 32 MiB')
  assert(!(await page.evaluate(()=>window.oversizeRead)))
  assert.deepEqual(errors,[])
  console.log('PASS fresh Chromium contexts: edited settings, STL+GLB, placed/unplaced assets, exact project/fused/both hybrid members, cancelled Open, pending lock, failed Open preserves selection, Undo and export.')
} finally {await browser.close()}
