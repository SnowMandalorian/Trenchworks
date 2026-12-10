// Production editor smoke test: node --import tsx <this file> http://127.0.0.1:<port>/
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {unzipSync} from 'fflate'
import {verifyStl} from '../../src/geometry/binaryStl.ts'
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright')
const url=new URL(process.argv[2]);assert(['localhost','127.0.0.1','[::1]'].includes(url.hostname))
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
try{
 for(const width of [1440,390]){
  const p=await browser.newPage({viewport:{width,height:900}})
  await p.goto(url.href)
  const btn=name=>p.getByRole('button',{name,exact:typeof name==='string'})
  if(width===390)await btn('Parts library').click()
  const kiln=btn('Kiln stack · 14 mm'),note=p.getByText(/Auto-placing the 14 mm Kiln stack/)
  await note.scrollIntoViewIfNeeded();assert(await note.isVisible())
  const box=await note.boundingBox();assert(box.x>=0&&box.x+box.width<=width+1&&box.y>=0&&box.y+box.height<=901)
  assert.equal(await kiln.getAttribute('aria-describedby'),await note.getAttribute('id'))
  await p.getByText('Filter samples',{exact:true}).click()
  const search=p.getByLabel('Search samples');await search.fill('spool');assert.equal(await note.count(),0)
  await search.fill('chimney');await note.waitFor()
  if(width===1440){
   await kiln.click();await btn('Add to library').click()
   await p.getByRole('status').filter({hasText:'Kiln stack added'}).waitFor()
   const card=btn(/^Kiln stack(?! ·)/);if(await card.getAttribute('aria-pressed')!=='true')await card.click()
   await btn('Auto-place part').click()
   const [saved]=await Promise.all([p.waitForEvent('download'),btn('Save project').click()])
   const project=JSON.parse(await readFile(await saved.path(),'utf8'))
   assert(project.tile.props.some(prop=>project.assets.some(a=>a.def.label==='Kiln stack'&&a.kind===prop.kind)))
   const downloads=[];p.on('download',d=>downloads.push(d.suggestedFilename()))
   await btn(/Export Fused STL/).click()
   await p.getByText(/A downward face exceeds the 45° print limit/).first().waitFor();assert.deepEqual(downloads,[])
   const [download]=await Promise.all([p.waitForEvent('download'),btn(/Hybrid Export/).click()])
   assert.deepEqual(downloads,[download.suggestedFilename()]);const parts=unzipSync(await readFile(await download.path()))
   const names=Object.keys(parts).filter(x=>x.endsWith('.stl'));assert.equal(names.length,2)
   assert(names.some(x=>x.includes('props_02'))&&names.some(x=>x.includes('base_04')))
   for(const name of names){const bytes=parts[name];assert(verifyStl(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length),name.includes('props_02')?project.tile.props.length:1)>10)}
   console.log('Fused rejected; Hybrid verified:',names.join(', '))
  }
  await p.close();console.log('Guidance visible and linked at',width)
 }
}finally{await browser.close()}
