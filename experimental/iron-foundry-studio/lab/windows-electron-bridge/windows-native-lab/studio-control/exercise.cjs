'use strict'
// Runs the assembled Studio Electron application, not a test HTML substitute.
const {app,dialog}=require('electron')
const fs=require('node:fs/promises')
const path=require('node:path')
const assert=require('node:assert/strict')
const {createHash}=require('node:crypto')
const target=path.resolve(process.argv.at(-3)),stage=path.resolve(process.argv.at(-2)),mode=process.argv.at(-1)
const root=path.dirname(path.dirname(target))
assert(process.platform==='win32'&&path.basename(root).startsWith('ifs-win-live-')&&['save','stale'].includes(mode))
const profile=path.join(root,'profile-'+mode)
require('node:fs').mkdirSync(profile,{recursive:true})
for(const property of ['appData','userData','sessionData'])app.setPath(property,profile)
const {sourceA,sourceB}=require('./synthetic_pair.cjs')
const events=[],downloads=[]
const lab=globalThis.__ifsWinStudioFixtureHarness={stage,observe:(method,result)=>events.push({method,result})}
const tick=ms=>new Promise(r=>setTimeout(r,ms))
async function until(label,test){
  for(let i=0;i<500;i++){if(await test())return;await tick(30)}
  throw Error('Waiting for '+label)
}
function init(){
 const by=id=>document.getElementById(id)
 const change=(id,v)=>{by(id).value=v;by(id).dispatchEvent(new Event('change'))}
 const load=inputs=>{
   const x=new DataTransfer()
   inputs.forEach((bytes,i)=>x.items.add(new File([Uint8Array.from(bytes)],['A-Pinned.stl','B-Pinned.stl'][i])))
   by('stl').files=x.files;by('stl').dispatchEvent(new Event('change'))
 }
 window.__winJoinExercise={by,change,load}
 return isSecureContext&&location.origin==='ifs://studio'&&typeof require==='undefined'&&
   !!document.querySelector('#table canvas')&&Object.keys(ifsWinStudioFixture).sort().join(',')==='observe,run,save'
}
async function exercise(wc){
 const js=s=>wc.executeJavaScript(s)
 const go=s=>js('{const {by,change,load}=window.__winJoinExercise;'+s+'}')
 const ready=()=>go("!by('win-fixture-join').disabled")
 const shown=()=>go("!by('win-fixture-save').hidden")
 let release,chooser
 dialog.showSaveDialog=async(_,opts)=>{
   assert.equal(opts.defaultPath,lab.adapter.destination)
   assert.deepEqual(opts.filters,[{name:'STL',extensions:['stl']}])
   chooser=true
   const pick={filePath:lab.adapter.destination,canceled:false}
   if(mode==='stale')return new Promise(r=>{release=()=>r(pick)})
   return pick
 }
 assert(await js('('+init.toString()+')()'))
 await until('workspace ready',()=>go("!by('stl').disabled"))
 assert.equal(await go("document.querySelectorAll('#pieces button').length"),0)
 await go('load('+JSON.stringify([[...sourceA],[...sourceB]])+')')
 await until('two imported articles',()=>go("document.querySelectorAll('#assets article').length === 2"))
 const place=i=>go("document.querySelectorAll('#assets article')["+i+"].querySelector('button:last-child').click()")
 await place(0)
 await until('first piece saved',()=>go("by('count').textContent==='1 piece'&&by('save').textContent.includes('Saved')"))
 await place(1)
 await until('second piece saved',()=>go("by('count').textContent==='2 pieces'&&by('save').textContent.includes('Saved')"))
 await go("change('kind','join')")
 assert.equal(await ready(),false)
 await go("change('x','0');change('y','0');change('z','0')")
 assert.equal(await ready(),false) // B-A rejected even after its translations reset
 await go("by('pieces').querySelector('button').click()")
 await until('approved pair in actual Table',ready)
 await go("change('z','1')")
 await until('non-identity pose is ineligible',()=>go("by('win-fixture-status').textContent==='Outside fixture scope'"))
 assert.equal(await ready(),false)
 assert.equal((await js('ifsWinStudioFixture.run()')).status,'refused')
 await go("change('z','0')")
 await until('approved pair restored',ready)
 await go("by('win-fixture-join').click()")
 await until('metadata-only hold',shown)
 const held=events.find(x=>x.result.status==='held')?.result
 assert(held)
 assert.deepEqual(Object.keys(held).sort(),['receipt','status'])
 assert.deepEqual(Object.keys(held.receipt).sort(),['bytes','faces','kind','printQualified','sha256'])
 assert.equal(held.receipt.sha256,lab.adapter.expected)
 assert.equal(held.receipt.bytes,3084); assert.equal(held.receipt.faces,60); assert.equal(held.receipt.printQualified,false)
 assert.equal(await go("by('result-image').hidden&&by('result').hidden"),true)
 await go("by('win-fixture-save').click()")
 await until('injected chooser reached',()=>chooser)
 let ntfs=null
 if(mode==='stale'){
   await go("change('z','1')")
   await until('held copy invalidated while chooser pending',async()=>!(await shown()))
   await until('main observed stale revision',()=>events.filter(x=>x.method==='observe').at(-1)?.result.eligible===false)
   release()
   await until('stale save refused',()=>events.some(x=>x.method==='save'&&x.result.status==='refused'))
   await assert.rejects(fs.access(lab.adapter.destination),{code:'ENOENT'})
 }else{
   await until('held result committed by Win64 helper',()=>go("by('win-fixture-status').textContent==='saved-working-copy'"))
   ntfs=events.find(x=>x.result.status==='saved-working-copy')?.result.ntfs
   assert(ntfs&&ntfs.verifiedLease&&ntfs.openHandle&&ntfs.noReplace&&ntfs.guardContained&&!ntfs.printQualified)
   const file=await fs.readFile(lab.adapter.destination)
   assert.equal(createHash('sha256').update(file).digest('hex'),lab.adapter.expected)
 }
 assert.equal((await js('ifsWinStudioFixture.save()')).status,'refused')
 assert.equal(await go("by('count').textContent==='2 pieces'"),true)
 assert.equal(downloads.length,0)
 await lab.adapter.close()
 for(const p of lab.adapter.guards)await assert.rejects(fs.access(p),{code:'ENOENT'})
 return {scope:'actual-studio-win64-synthetic-only',mode,platform:process.platform,electron:process.versions.electron,
  inputs:2,faces:60,joinedBytes:3084,sha256:held.receipt.sha256,rendererResultBytes:0,
  injectedChooser:true,realChooserTested:false,oneUse:true,knownPlacementOnly:true,staleRejected:mode==='stale',
  scratchRemoved:true,printQualified:false,controls:23,ntfs,...lab.adapter.timing()}
}
const timer=setTimeout(()=>{console.error('Windows live synthetic expired');app.exit(2)},75_000)
dialog.showErrorBox=(_,m)=>{console.error(m);app.exit(2)}
app.on('web-contents-created',(_e,wc)=>{
 wc.on('console-message',e=>{if(e.level==='error')console.error(e.message)})
 wc.session.on('will-download',(event,item)=>{event.preventDefault();downloads.push(item.getFilename())})
 wc.once('did-finish-load',()=>{
   exercise(wc).then(proof=>{
     clearTimeout(timer)
     console.log(JSON.stringify(proof));console.log('IFS_WIN_LIVE_STUDIO_PASS '+mode)
     app.exit(0)
   }).catch(async err=>{
     clearTimeout(timer);console.error(err);await lab.adapter?.close().catch(()=>{});app.exit(1)
   })
 })
})
require(target)
