'use strict'
const fs = require('node:fs/promises')
const { constants } = require('node:fs')
const path = require('node:path')
const {inflateRawSync}=require('node:zlib')
const { createHash, randomUUID } = require('node:crypto')
const SHA = '38fe1528957f273bb86a6da70bbd440aa7ee8f4558b4b31276bf8acfb00624b3'
const PROVIDER = 'Resin2FDM Advanced'
const VERSION = '1.6.1'
const HASH = /^[a-f0-9]{64}$/
const MAX_INPUT = 84 + 50 * 350000
const MAX_OUTPUT = 84 + 50 * 1100000
const MAX_PREVIEW = 350000 * 9
const sha = b => createHash('sha256').update(b).digest('hex')
const need = (ok, msg) => { if (!ok) throw Error(msg) }
const same = (left, right) => Array.isArray(left) && left.length === right.length &&
  JSON.stringify([...left].sort()) === JSON.stringify([...right].sort())
function identity(receipt, source) {
  need(receipt?.sourceSHA256 === source && receipt.provider === PROVIDER &&
    receipt.providerVersion === VERSION && receipt.providerSHA256 === SHA, 'Local provider identity or source checksum failed.')
}
function validateInspection(report, source) {
  identity(report, source)
  const ids = new Set()
  let remaining = MAX_PREVIEW
  need(Array.isArray(report.parts)&&report.parts.length<=2048,'Cannot verify the loose parts returned by the local provider.')
  need(report.parts.length>=3,'Cannot assign separate sculpt, editable and protected roles. Fused artwork cannot be separated in this workflow, and part count does not prove safe roles.')
  return report.parts.map(p => {
    need(typeof p?.id === 'string' && HASH.test(p.id) && !ids.has(p.id), 'Invalid or duplicate part ID.')
    ids.add(p.id)
    const b = p.bounds
    need(Array.isArray(b) && b.length === 2 && b.every(v => Array.isArray(v) && v.length === 3 &&
      v.every(x => Number.isFinite(x) && Math.abs(x) <= 10000)) && b[0].every((v, i) => v <= b[1][i]), 'Invalid part bounds.')
    need(Number.isSafeInteger(p.faces) && p.faces > 0 && p.faces <= 350000, 'Invalid face count.')
    const v = p.preview
    need(Array.isArray(v) && v.length >= 9 && v.length <= remaining && v.length <= 9 * p.faces &&
      v.length % 9 === 0 && v.every((x, i) => Number.isFinite(x) && x >= b[0][i % 3] - 0.0001 && x <= b[1][i % 3] + 0.0001),
    'Missing, out-of-bounds or oversized triangle preview.')
    remaining -= v.length
    return { id:p.id, faces:p.faces, bounds:b, preview:Float32Array.from(v) }
  })
}
function validatePlan(plan, parts, source) {
  need(plan?.sourceSHA256 === source && plan.edits?.length === 1 && plan.edits[0]?.kind === 'wrap',
    'Confirm one Wrap for this exact original.')
  const r = plan.roles
  need(r && [r.miniature,r.supports,r.protected].every(a=>Array.isArray(a)&&a.length>0&&a.length<=2048),
    'Confirm sculpt, editable support and protected support roles.')
  const groups = [...r.miniature,...r.supports,...r.protected]
  const ids = new Map(parts.map(p=>[p.id,p.bounds]))
  need(groups.length === parts.length && new Set(groups).size === parts.length && groups.every(id=>ids.has(id)),
    'Assign every part once.')
  const selected=plan.edits[0].parts, z=plan.zoneZ
  need(Array.isArray(selected)&&selected.length>=2&&selected.length<=8&&new Set(selected).size===selected.length&&
    selected.every(id=>r.supports.includes(id)), 'Select two to eight distinct editable supports.')
  const ceiling=Math.min(...r.miniature.map(id=>ids.get(id)[0][2]))-.5
  const floor=Math.min(...r.protected.map(id=>ids.get(id)[0][2]))+.5
  need(Array.isArray(z)&&z.length===2&&z.every(Number.isFinite)&&z[0]>=floor&&z[1]<=ceiling&&z[1]>z[0]&&
    selected.every(id=>ids.get(id)[0][2]>=z[0]&&ids.get(id)[1][2]<=z[1]&&ids.get(id)[1][2]<ceiling&&
      ids.get(id)[1][2]-ids.get(id)[0][2]>.2), 'The zone must enclose the selected support parts and clear protected base and sculpt.')
  return {v:1, sourceSHA256:source, miniature:r.miniature, supports:r.supports, protected:r.protected, selected, zoneZ:z}
}
function binary(bytes,max=MAX_OUTPUT) {
  return Buffer.isBuffer(bytes)&&bytes.length>84&&bytes.length<=max&&bytes.readUInt32LE(80)>0&&
    bytes.length===84+50*bytes.readUInt32LE(80)
}
function sameHandle(a,b) {
  return a.isFile()&&b.isFile()&&a.dev===b.dev&&a.ino===b.ino&&a.nlink===1&&b.nlink===1&&a.size===b.size&&a.mtimeMs===b.mtimeMs
}
async function readFile(folder, name, limit, anchored=false) {
  const root=await fs.realpath(folder)
  need(!anchored||root===folder,'Provider output was redirected.')
  const file=path.join(root,name)
  const st=await fs.lstat(file)
  need(st.isFile()&&!st.isSymbolicLink()&&st.nlink===1&&st.size>0&&st.size<=limit, 'Invalid provider output file or handle.')
  need(await fs.realpath(file)===file, 'Provider output left the staging folder.')
  const handle=await fs.open(file,constants.O_RDONLY|(constants.O_NOFOLLOW||0))
  try{
    need(sameHandle(st,await handle.stat()), 'Provider output handle was replaced.')
    const bytes=Buffer.alloc(st.size)
    let offset=0
    while(offset<bytes.length){
      const row=await handle.read(bytes,offset,bytes.length-offset,offset)
      need(row.bytesRead>0,'Provider output shrank during verification.')
      offset+=row.bytesRead
    }
    need((await handle.read(Buffer.alloc(1),0,1,bytes.length)).bytesRead===0&&sameHandle(st,await handle.stat())&&sameHandle(st,await fs.lstat(file))&&
      await fs.realpath(file)===file, 'Provider output changed during verification.')
    return bytes
  }finally{await handle.close()}
}
// The worker proposes one bounded edit. Never trust a renderer-supplied plan as
// the eligible set. A corrected role cannot promote a new shaft for editing.
function validateReinforce(plan, parts, source, eligible) {
  need(plan && plan.v===1 && plan.sourceSHA256===source &&
    same(Object.keys(plan),['v','sourceSHA256','miniature','supports','protected','selected','zoneZ','targetDiameterMm']) &&
    [1.2,1.3].includes(plan.targetDiameterMm), 'No verified reinforcement plan for this original.')
  const groups=[plan.miniature,plan.supports,plan.protected]
  need([...groups,plan.selected].every(a=>Array.isArray(a)&&a.length>0&&a.length<=parts.length),
    'Cannot verify the miniature and original support roles.')
  const ids=new Map(parts.map(p=>[p.id,p.bounds]))
  const all=groups.flat()
  need(all.length===parts.length && new Set(all).size===parts.length && all.every(id=>ids.has(id)) &&
    new Set(plan.selected).size===plan.selected.length && plan.selected.every(id=>plan.supports.includes(id)),
    'Assign each part once. Only eligible supports can change.')
  // Reinforce changes interior bands, not Wrap's entire lower components.
  // A role proposal is not collision evidence: the separate geometry gate
  // must verify before/after clearances, contacts and untouched tips.
  const envelope=(eligible??plan).selected
  const floor=Math.min(...envelope.map(id=>ids.get(id)[0][2]))
  const ceiling=Math.max(...envelope.map(id=>ids.get(id)[1][2]))
  const z=plan.zoneZ
  need(Array.isArray(z)&&z.length===2&&z.every(Number.isFinite)&&floor<=z[0]&&z[0]<z[1]&&z[1]<=ceiling&&
    plan.selected.every(id=>ids.get(id)[0][2]<z[1]&&ids.get(id)[1][2]>z[0]),
    'The proposed edit falls outside the shaft band. Nothing changed.')
  if(eligible) {
    const keep=eligible.selected.filter(id=>!plan.selected.includes(id))
    need(same(plan.miniature,eligible.miniature)&&same(plan.protected,[...eligible.protected,...keep])&&
      same(plan.supports,eligible.supports.filter(id=>!keep.includes(id)))&&plan.selected.every(id=>eligible.selected.includes(id)) &&
      JSON.stringify(z)===JSON.stringify(eligible.zoneZ),
      'That correction needs a new safety check. The miniature and base must stay protected.')
  }
  return plan
}
function inspectReinforcement(report, parts, original) {
  need(report.reinforce, 'Could not reliably separate the miniature, base and editable shafts. Try a pre-supported STL with distinct parts. Nothing changed.')
  need(parts.every(p=>p.preview.length===p.faces*9)&&parts.reduce((sum,p)=>sum+p.faces,0)===original.readUInt32LE(80),
    'A complete preview of every part is required. Nothing changed.')
  return validateReinforce(report.reinforce,parts,sha(original))
}
function validateMeasurements(receipt, confirmed) {
  const rows=receipt.measurements
  const range=v=>Array.isArray(v)&&v.length===2&&v.every(Number.isFinite)&&v[0]>0&&v[0]<=v[1]
  need(receipt.operation==='reinforce'&&receipt.targetDiameterMm===confirmed.targetDiameterMm&&
    Array.isArray(rows)&&rows.length===confirmed.selected.length&&same(rows.map(r=>r?.id),confirmed.selected)&&
    rows.every(r=>Number.isFinite(r.wallMm)&&r.wallMm>0&&range(r.beforeMm)&&range(r.afterMm)&&
      r.afterMm[0]>=1&&r.afterMm[1]<=1.4&&r.afterMm[0]>r.beforeMm[0]&&r.afterMm[1]>r.beforeMm[1]),
    'The edited shafts could not be verified in the 1-1.4 mm range. Nothing changed.')
  return {count:rows.length,min:Math.min(...rows.map(r=>r.afterMm[0])),max:Math.max(...rows.map(r=>r.afterMm[1]))}
}
async function validateOutput(jobRoot, confirmed, allowProof, original, stagedPlanSHA256) {
  need(await fs.realpath(jobRoot)===jobRoot,'Job root was redirected.')
  const folder=path.join(jobRoot,'output'), st=await fs.lstat(folder)
  need(st.isDirectory()&&!st.isSymbolicLink()&&await fs.realpath(folder)===folder,'Provider output was redirected.')
  const names=await fs.readdir(folder)
  need(same(names,['miniature.stl','supports.stl','delta.stl','receipt.json']),'Provider returned unexpected output files.')
  const reinforce=Object.hasOwn(confirmed,'targetDiameterMm')
  const receiptBytes=await readFile(folder,'receipt.json',1048576,true)
  const receipt=JSON.parse(receiptBytes)
  identity(receipt,confirmed.sourceSHA256)
  need(receipt.protectedUnchanged===true&&receipt.noLevelCube===true&&same(receipt.selected,confirmed.selected)&&
    JSON.stringify(receipt.zoneZ)===JSON.stringify(confirmed.zoneZ), 'The requested edit and protected parts could not be verified.')
  // No live reinforce proof schema has been qualified. A worker claim alone is
  // insufficient; the independent verifier must accept the exact staged bytes.
  let summary
  if(reinforce) {
    need(binary(original,MAX_INPUT)&&sha(original)===confirmed.sourceSHA256,'Original changed before verification.')
    const stagedPlan=await readFile(jobRoot,'confirmed.json',160000,true)
    need(sha(stagedPlan)===stagedPlanSHA256 && JSON.stringify(JSON.parse(stagedPlan))===JSON.stringify(confirmed),
      'The staged plan changed before verification.')
    need(sha(await readFile(jobRoot,'source.stl',MAX_INPUT,true))===confirmed.sourceSHA256,
      'The staged model changed before verification.')
    summary=validateMeasurements(receipt,confirmed)
  } else need(receipt.proofVersion==='ifs-wrap-solid-delta-v1','Independent evidence for this Wrap was not verified.')
  need(typeof allowProof==='function','Independent evidence was not verified.')
  const output={}
  for(const part of ['miniature','supports','delta']){
    const item=await readFile(folder,part+'.stl',MAX_OUTPUT,true)
    need(binary(item)&&sha(item)===receipt.outputSHA256?.[part], 'Output format or checksum failed.')
    output[part]=item
  }
  need(await fs.realpath(jobRoot)===jobRoot&&await fs.realpath(folder)===folder,'Provider output was redirected.')
  const expected={...receipt.outputSHA256}
  const digest=sha(Buffer.from(JSON.stringify([receipt,confirmed])))
  // Byte hashes are verifier inputs, never approval. Pin raw files as received,
  // not a reserialized receipt whose whitespace or key order could differ.
  const evidence=reinforce?Object.freeze({
    sourceSHA256:sha(original),confirmedSHA256:stagedPlanSHA256,receiptSHA256:sha(receiptBytes),
    miniatureSHA256:sha(output.miniature),supportsSHA256:sha(output.supports),deltaSHA256:sha(output.delta),
  }):undefined
  need((await allowProof(receipt,confirmed,output,original,evidence))===true, 'Independent evidence was not verified.')
  need(digest===sha(Buffer.from(JSON.stringify([receipt,confirmed])))&&
    ['miniature','supports','delta'].every(name=>sha(output[name])===expected[name])&&
    (!reinforce||sha(original)===confirmed.sourceSHA256),'Bytes or instructions changed during verification.')
  if(reinforce) return {miniature:output.miniature,supports:output.supports,summary}
  return output
}
// Accept only the bounded local ZIP layout produced by the A1 project writer.
function checkOfficial3mf(bytes){
  need(bytes instanceof Uint8Array&&bytes.byteLength>=22&&bytes.byteLength<=128*1024*1024,'No valid 3MF to save.')
  const b=Buffer.from(bytes), end=b.length-22
  const req=new Set(['[Content_Types].xml','_rels/.rels','3D/3dmodel.model','Metadata/model_settings.config','Metadata/project_settings.config'])
  need(b.readUInt32LE(end)===0x06054b50&&b.readUInt16LE(end+8)===5&&b.readUInt16LE(end+10)===5&&b.readUInt16LE(end+20)===0,'Malformed A1 3MF.')
  const cd=b.readUInt32LE(end+16)
  need(cd+b.readUInt32LE(end+12)===end,'Malformed A1 3MF directory.')
  let off=cd
  for(let i=0;i<5;i++){
    need(off+46<=end&&b.readUInt32LE(off)===0x02014b50,'Malformed A1 3MF entry.')
    const method=b.readUInt16LE(off+10), n=b.readUInt16LE(off+28), extra=b.readUInt16LE(off+30), comment=b.readUInt16LE(off+32)
    const local=b.readUInt32LE(off+42), size=b.readUInt32LE(off+20)
    need(n>0&&off+46+n+extra+comment<=end&&local+30<=cd&&b.readUInt32LE(local)===0x04034b50,'Malformed A1 3MF entry.')
    const name=b.toString('utf8',off+46,off+46+n), start=local+30+n+b.readUInt16LE(local+28)
    need(req.delete(name)&&b.readUInt16LE(local+26)===n&&b.toString('utf8',local+30,local+30+n)===name&&
      b.readUInt16LE(local+8)===method&&(method===0||method===8)&&start+size<=cd,'Unexpected A1 3MF entry.')
    if(name==='Metadata/project_settings.config'||name==='Metadata/model_settings.config'){
      const data=b.subarray(start,start+size)
      const xml=(method===8?inflateRawSync(data,{maxOutputLength:262144}):data).toString('utf8')
      if(name.endsWith('project_settings.config')){
        const j=JSON.parse(xml)
        need(j.printer_settings_id==='Bambu Lab A1 0.2 nozzle'&&j.print_settings_id==='0.06mm High Quality @BBL A1 0.2 nozzle'&&
          j.layer_height==='0.06'&&JSON.stringify(j.nozzle_diameter)==='["0.2"]'&&j.enable_support==='0','Incorrect A1 miniature profile.')
      }else need(xml.includes('Miniature')&&xml.includes('Authored supports'),'3MF is missing the separate authored parts.')
    }
    off+=46+n+extra+comment
  }
  need(!req.size&&off===end,'Incomplete A1 3MF.')
  return b
}
function mountAdvancedResin({ipcMain,dialog,app,entry,getWindow,qualifiedWindowsRunner=null}) {
  const runner=process.platform==='win32'?qualifiedWindowsRunner:null
  const officialMode=!!(runner&&typeof runner.convert==='function'&&typeof runner.inspect==='function')
  const legacyEnabled=!!(runner&&typeof runner.run==='function'&&typeof runner.allowReinforceProof==='function')
  const enabled=officialMode||legacyEnabled
  let vendor, review, active
  const scope=e=>{
    const win=getWindow()
    need(win&&!win.isDestroyed()&&e.sender===win.webContents&&
      e.senderFrame===win.webContents.mainFrame&&e.senderFrame.url===entry, 'Only the Studio window can prepare this model.')
  }
  const emitStage=msg=>{
    try{
      const win=getWindow()
      if(win&&!win.isDestroyed())win.webContents.send('ifs-advanced:stage',String(msg))
    }catch{}
  }
  ipcMain.handle('ifs-advanced:available',e=>{scope(e);return officialMode?runner.available():enabled})
  for(const [name,fn] of Object.entries({choose,inspect,reinforce,cancel,'inspect-official':inspectOfficial,convert,save})){
    ipcMain.handle('ifs-advanced:'+name,(e,...args)=>{
      scope(e);need(enabled,'Support conversion is not qualified on this Windows build.')
      if(name!=='cancel')need(!active,'Finish or cancel the current check first.')
      return fn(...args)
    })
  }
  app.on('before-quit',()=>active?.abort())
  async function choose(){
    if(officialMode)return runner.choose()
    vendor=review=undefined
    return job(async(_folder,signal)=>{
      const choice=await dialog.showOpenDialog(getWindow(),{
        title:'Choose your official Resin2FDM Advanced 1.6.1 ZIP',properties:['openFile'],
        filters:[{name:'Resin2FDM ZIP',extensions:['zip']}],
      })
      if(choice.canceled||signal.aborted)return false
      const file=choice.filePaths[0]
      const data=await readFile(path.dirname(file),path.basename(file),200000)
      need(!signal.aborted&&sha(data)===SHA,'This ZIP does not match the verified Advanced 1.6.1 archive.')
      vendor=data
      return true
    })
  }
  async function inspectOfficial(source, hash, opts){
    need(officialMode,'Official adapter is not enabled.')
    need(source instanceof Uint8Array&&source.length<=100_000_084&&typeof hash==='string'&&HASH.test(hash),
      'Choose a valid binary STL first.')
    const ctl=new AbortController()
    active=ctl
    try{
      return await runner.inspect(new Uint8Array(source),hash,opts||{},emitStage,ctl.signal)
    }finally{if(active===ctl)active=undefined}
  }
  async function convert(source, hash, opts){
    need(officialMode,'Official adapter is not enabled.')
    need(source instanceof Uint8Array&&source.length<=100_000_084&&typeof hash==='string'&&HASH.test(hash),
      'Choose a valid binary STL first.')
    const ctl=new AbortController()
    active=ctl
    try{
      return await runner.convert(new Uint8Array(source),hash,opts||{},emitStage,ctl.signal)
    }finally{if(active===ctl)active=undefined}
  }
  async function save(bytes, suggestedName){
    const payload=checkOfficial3mf(bytes)
    const ctl=new AbortController()
    active=ctl
    try{ return await saveChecked(payload,suggestedName,ctl.signal) }
    finally{if(active===ctl)active=undefined}
  }
  async function saveChecked(bytes,suggestedName,signal){
    const cleanName=String(suggestedName||'miniature-A1.3mf').replace(/[^a-zA-Z0-9._ -]/g,'_')
    const res=await dialog.showSaveDialog(getWindow(),{
      title:'Save Bambu Studio A1 0.2 mm 3MF',
      defaultPath:cleanName.endsWith('.3mf')?cleanName:cleanName+'.3mf',
      filters:[{name:'3MF Project',extensions:['3mf']}],
    })
    if(res.canceled||!res.filePath||signal.aborted)return {saved:false}
    const target=res.filePath
    need(path.extname(target).toLowerCase()==='.3mf','Save to a new filename ending in .3mf.')
    const tmp=path.join(path.dirname(target),`.ifs-tmp-${randomUUID()}.3mf`)
    try{
      await fs.writeFile(tmp,bytes,{flag:'wx'})
      if(signal.aborted)return {saved:false}
      try{await fs.link(tmp,target)}
      catch(err){
        if(err.code==='EEXIST')throw Error('That file already exists. Choose a new name; nothing was overwritten.')
        throw err
      }
      return {saved:true,filePath:target}
    }finally{await fs.rm(tmp,{force:true}).catch(()=>{})}
  }
  async function inspect(source, hash) {
    review=undefined
    need(vendor&&source instanceof Uint8Array&&source.length<=MAX_INPUT&&typeof hash==='string'&&HASH.test(hash),
      'Choose the verified ZIP and exact original STL first.')
    const original=Buffer.from(source)
    need(binary(original,MAX_INPUT)&&sha(original)===hash,'The full original STL did not match.')
    const zip=vendor
    return job(async(folder,signal)=>{
      await stage(folder,original,zip)
      await runner.run('inspect',folder,signal)
      need(!signal.aborted,'Cancelled.')
      const report=JSON.parse(await readFile(folder,'inspection.json',64*1024*1024,true))
      const parts=validateInspection(report,hash)
      const proposal=inspectReinforcement(report,parts,original)
      const next={parts,token:randomUUID(),sourceSHA256:hash,original,proposal}
      need(!signal.aborted,'Cancelled.')
      review=next
      return {parts,token:review.token,sourceSHA256:hash,proposal}
    })
  }
  async function reinforce(token, plan){
    need(vendor&&review&&token===review.token,'Inspect this exact source again.')
    const current=review
    const confirmed=validateReinforce(plan,current.parts,current.sourceSHA256,current.proposal)
    return job(async(folder,signal)=>{
      await stage(folder,current.original,vendor)
      const stagedPlan=Buffer.from(JSON.stringify(confirmed))
      need(stagedPlan.length<=160000,'The support plan is too large for verification.')
      const planHash=sha(stagedPlan)
      await fs.writeFile(path.join(folder,'confirmed.json'),stagedPlan,{flag:'wx'})
      need(!signal.aborted,'Cancelled.')
      await runner.run('reinforce',folder,signal)
      need(!signal.aborted,'Cancelled.')
      const out=await validateOutput(folder,confirmed,(...args)=>runner.allowReinforceProof(...args),current.original,planHash)
      need(!signal.aborted&&review===current,'Cancelled.')
      return out
    })
  }
  function cancel(){review=undefined;active?.abort();return true}
  async function job(run){
    const controller=new AbortController()
    active=controller
    let folder
    try{folder=await fs.mkdtemp(path.join(await fs.realpath(app.getPath('temp')),'ifs-wrap-'));return await run(folder,controller.signal)}
    finally{try{if(folder)await fs.rm(folder,{recursive:true,force:true})}finally{active=undefined}}
  }
  async function stage(folder,original,zip){
    await fs.writeFile(path.join(folder,'source.stl'),original,{flag:'wx'})
    await fs.writeFile(path.join(folder,'vendor.zip'),zip,{flag:'wx'})
  }
}
module.exports={validateReinforce,inspectReinforcement,validateMeasurements,mountAdvancedResin,validateInspection,validatePlan,validateOutput,SHA,PROVIDER,VERSION}
