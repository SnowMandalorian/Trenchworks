'use strict'
const fs=require('node:fs/promises')
const os=require('node:os')
const path=require('node:path')
const assert=require('node:assert/strict')
const test=require('node:test')
const {createHash}=require('node:crypto')
const m=require('./advancedResinIpc.cjs')
const id=n=>String(n).repeat(64)
const source=id(0),identity={sourceSHA256:source,provider:m.PROVIDER,providerVersion:m.VERSION,providerSHA256:m.SHA}
const part=(n,bounds)=>({id:id(n),faces:12,bounds,preview:Array(3).fill(bounds[0]).flat()})
const parts=[part(1,[[-4,-4,10],[4,4,14]]),part(2,[[-2,-1,2],[-1,1,5]]),part(3,[[1,-1,2],[2,1,5]]),part(4,[[-5,-5,0],[5,5,1]])]
const plan={sourceSHA256:source,roles:{miniature:[id(1)],supports:[id(2),id(3)],protected:[id(4)]},edits:[{kind:'wrap',parts:[id(2),id(3)]}],zoneZ:[1.5,5.5]}
test('mock: actual preview triangle schema, exact partition, single Wrap and lower-zone checks',()=>{
 const found=m.validateInspection({...identity,parts},source)
 assert.equal(found[1].preview.length,9); assert.ok(found[1].preview instanceof Float32Array)
 assert.equal(m.validatePlan(plan,found,source).v,1)
 const bad=parts.map((p,i)=>i===0?{...p,preview:[...p.preview.slice(0,8),9999]}:p)
 assert.throws(()=>m.validateInspection({...identity,parts:bad},source),/bounds/)
 assert.throws(()=>m.validateInspection({...identity,parts:[parts[0],parts[0],parts[2]]},source),/duplicate/)
 assert.throws(()=>m.validatePlan({...plan,zoneZ:[2.5,6]},found,source),/zone/)
 assert.throws(()=>m.validatePlan({...plan,edits:[{kind:'brace',parts:[id(2),id(3)]}]},found,source),/one Wrap/)
 assert.throws(()=>m.validatePlan({...plan,roles:{...plan.roles,protected:[id(1)]}},found,source),/every/)
})
test('mock: absent proof, incorrect protected flags and changed output files refuse',async()=>{
 const job=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'ifs-wrap-mock-')))
 const folder=path.join(job,'output'); await fs.mkdir(folder)
 try{
   const file=Buffer.alloc(134);file.writeUInt32LE(1,80)
   const hash=createHash('sha256').update(file).digest('hex')
   const confirmed={sourceSHA256:source,selected:[id(2),id(3)],zoneZ:plan.zoneZ}
   const receipt={...identity,...confirmed,protectedUnchanged:true,noLevelCube:true,outputSHA256:{miniature:hash,supports:hash,delta:hash}}
   for(const p of ['miniature','supports','delta'])await fs.writeFile(path.join(folder,p+'.stl'),file)
   const save=x=>fs.writeFile(path.join(folder,'receipt.json'),JSON.stringify(x))
   await save(receipt)
   await assert.rejects(m.validateOutput(job,confirmed,()=>true),/not verified/)
   const withProof={...receipt,proofVersion:'ifs-wrap-solid-delta-v1'}
   await save(withProof)
   await assert.rejects(m.validateOutput(job,confirmed,()=>false),/not verified/)
   assert.equal((await m.validateOutput(job,confirmed,()=>true)).delta.length,134)
   await save({...withProof,protectedUnchanged:false})
   await assert.rejects(m.validateOutput(job,confirmed,()=>true),/protected/)
   await save(withProof);file[100]=99
   await fs.writeFile(path.join(folder,'supports.stl'),file)
   await assert.rejects(m.validateOutput(job,confirmed,()=>true),/checksum/)
   const diverted=path.join(job,'diverted')
   await fs.rename(folder,diverted);await fs.symlink(diverted,folder,'junction')
   await assert.rejects(m.validateOutput(job,confirmed,()=>true),/redirected/)
   await fs.unlink(folder);await fs.rename(diverted,folder)
   await fs.rename(path.join(folder,'supports.stl'),path.join(job,'file.stl'))
   await fs.link(path.join(job,'file.stl'),path.join(folder,'supports.stl'))
   await assert.rejects(m.validateOutput(job,confirmed,()=>true),/invalid provider output file or handle/i)
 }finally{await fs.rm(job,{recursive:true,force:true})}
})
test('production mounts no qualified runner; trusted top frame denied and unrelated renderer rejected',async()=>{
 const handles={}
 const sender={},frame={url:'ifs://studio/index.html'}
 sender.mainFrame=frame
 m.mountAdvancedResin({ipcMain:{handle:(k,f)=>{handles[k]=f}},app:{on:()=>{}},entry:frame.url,getWindow:()=>({isDestroyed:()=>false,webContents:sender})})
 const event={sender,senderFrame:frame}
 assert.equal(handles['ifs-advanced:available'](event),false)
 assert.throws(()=>handles['ifs-advanced:inspect'](event),/not qualified/)
 assert.throws(()=>handles['ifs-advanced:available']({sender:{},senderFrame:frame}),/Only the Studio/)
})
const nativePlan={v:1,sourceSHA256:source,miniature:[id(1)],supports:[id(2),id(3)],protected:[id(4)],
 selected:[id(2),id(3)],targetDiameterMm:1.3,zoneZ:[2.1,4.9]}
const original=Buffer.alloc(84+50*48);original.writeUInt32LE(48,80)
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
test('reinforce proposal: full-facet view, exact original, fixed groups and vetoes only',()=>{
 const p={...nativePlan,sourceSHA256:digest(original)}
 const report={...identity,sourceSHA256:digest(original),reinforce:p,parts:parts.map(x=>({...x,preview:Array(12).fill(x.preview).flat()}))}
 const rows=m.validateInspection(report,digest(original))
 assert.equal(m.inspectReinforcement(report,rows,original),p)
 assert.throws(()=>m.inspectReinforcement(report,parts,original),/complete preview/)
 assert.throws(()=>m.inspectReinforcement({...report,reinforce:null},rows,original),/separate/)
 const veto={...p,supports:[id(3)],protected:[id(4),id(2)],selected:[id(3)],targetDiameterMm:1.2}
 assert.equal(m.validateReinforce(veto,rows,digest(original),p),veto)
 for(const overrides of [{selected:[id(2),id(2)]},{selected:[]},{selected:[id(1)]},{selected:[id(4)]},
     {targetDiameterMm:1.1},{targetDiameterMm:1.8},{targetDiameterMm:'1.3'},{selected:[id(9)]},{sourceSHA256:source},
     {zoneZ:[1.5,5.4]},{zoneZ:[1.5,11]},{zoneZ:[1.5,NaN]},{unverified:true},
     {protected:[id(1)],miniature:[id(4)]}]){
   assert.throws(()=>m.validateReinforce({...p,...overrides},rows,digest(original),p))
 }
})
test('reinforcement report needs exact selected IDs, real growth and each measured diameter inside 1–1.4 mm',()=>{
 const row={id:id(2),wallMm:.1,beforeMm:[1,1.1],afterMm:[1.2,1.3]}
 const report={operation:'reinforce',targetDiameterMm:1.3,measurements:[row,{...row,id:id(3)}]}
 assert.deepEqual(m.validateMeasurements(report,nativePlan),{count:2,min:1.2,max:1.3})
 for(const change of [{id:id(3)},{wallMm:0},{beforeMm:[1.3,1.4]},{afterMm:[.99,1.3]},
     {afterMm:[1.01,1.4001]},{afterMm:[NaN,1.2]},{afterMm:[1.2,1.1]}]){
   assert.throws(()=>m.validateMeasurements({...report,measurements:[{...row,...change},report.measurements[1]]},nativePlan))
 }
 assert.throws(()=>m.validateMeasurements({...report,operation:'wrap'},nativePlan))
 assert.throws(()=>m.validateMeasurements({...report,targetDiameterMm:1.2},nativePlan))
})
test('synthetic reinforcement: false, truthy, mutated and absent independent evidence all fail',async()=>{
 const root=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'ifs-reinforce-test-')))
 try{
   const folder=path.join(root,'output')
   await fs.mkdir(folder)
   const confirmed={...nativePlan,sourceSHA256:digest(original)}
   const r={...identity,sourceSHA256:confirmed.sourceSHA256,operation:'reinforce',selected:confirmed.selected,
    zoneZ:confirmed.zoneZ,targetDiameterMm:1.3,protectedUnchanged:true,noLevelCube:true,outputSHA256:{},
    measurements:confirmed.selected.map(id=>({id,wallMm:.08,beforeMm:[1,1.1],afterMm:[1.2,1.3]}))}
   for(const key of ['miniature','supports','delta']){
     const b=Buffer.alloc(134);b.writeUInt32LE(1,80)
     await fs.writeFile(path.join(folder,key+'.stl'),b)
     r.outputSHA256[key]=digest(b)
   }
   await fs.writeFile(path.join(folder,'receipt.json'),JSON.stringify(r))
   const planBytes=Buffer.from(JSON.stringify(confirmed,null,2))
   await fs.writeFile(path.join(root,'confirmed.json'),planBytes)
   await fs.writeFile(path.join(root,'source.stl'),original)
   const check=(verify,sourceBytes=original)=>m.validateOutput(root,confirmed,verify,sourceBytes,digest(planBytes))
   for(const bad of [null,()=>false,()=>({ok:true}),()=>1,()=>Promise.resolve('true')])await assert.rejects(check(bad),/not verified/)
   await assert.rejects(check(()=>true,Buffer.alloc(7)),/Original changed/)
   await assert.rejects(check((r,c,bytes)=>{bytes.supports[100]=123;return true}),/changed during/)
   const result=await check((r,c,b,o,proof)=>{
     assert.ok(Object.isFrozen(proof))
     assert.deepEqual(proof,{sourceSHA256:digest(o),confirmedSHA256:digest(planBytes),
       receiptSHA256:digest(JSON.stringify(r)),miniatureSHA256:digest(b.miniature),
       supportsSHA256:digest(b.supports),deltaSHA256:digest(b.delta)})
     return true
   })
   await fs.writeFile(path.join(root,'confirmed.json'),Buffer.from(JSON.stringify(confirmed)))
   await assert.rejects(check(()=>true),/staged plan changed/)
   await fs.writeFile(path.join(root,'confirmed.json'),planBytes)
   await fs.writeFile(path.join(root,'source.stl'),Buffer.alloc(134))
   await assert.rejects(check(()=>true),/staged model changed/)
   assert.equal(result.summary.count,2);assert.equal(result.delta,undefined)
 }finally{await fs.rm(root,{recursive:true,force:true})}
})

test('verifyConvertedResin accepts valid thickened output and rejects thin tips, altered miniature, extra LevelCube faces, and welded input',()=>{
 const {verifyConvertedResin}=require('./verifyConvertedResin.cjs')
 const makeStl=(tris)=>{
   const buf=Buffer.alloc(84+50*tris.length)
   buf.writeUInt32LE(tris.length,80)
   tris.forEach((t,i)=>{
     const off=84+i*50
     buf.writeFloatLE(0,off);buf.writeFloatLE(0,off+4);buf.writeFloatLE(1,off+8)
     for(let v=0;v<3;v++)for(let c=0;c<3;c++)buf.writeFloatLE(t[v][c],off+12+v*12+c*4)
   })
   return buf
 }
 const tri=(a,b,c)=>[a,b,c]
 const miniTris=[tri([0,0,5],[2,0,5],[0,2,5]),tri([0,0,7],[2,0,7],[0,2,7])]
 const supTris=[tri([0,0,0],[1,0,0],[0,1,0]),tri([0,0,4],[0.5,0,4],[0,0.5,4])]
 const source=makeStl([...miniTris,...supTris])
 const mini=makeStl(miniTris)
 const sup=makeStl(supTris)
 const receipt={
   sourceSHA256:digest(source),
   miniatureFaces:2,
   supportsFaces:2,
   noLevelCube:true,
   partCount:2,
   modifiedTipsCount:1,
   untouchedTipsCount:0,
   tips:[{partIndex:1,tipZ:4.5,widthMm:0.44,thickened:true}]
 }
 const ok=verifyConvertedResin({sourceBytes:source,miniatureBytes:mini,supportsBytes:sup,receipt})
 assert.equal(ok.verifiedContacts,1)
 assert.equal(ok.minVerifiedTipWidthMm,0.44)
 assert.throws(()=>verifyConvertedResin({
   sourceBytes:source,miniatureBytes:mini,supportsBytes:sup,
   receipt:{...receipt,tips:[{partIndex:1,tipZ:4.5,widthMm:0.18,thickened:false}]}
 }),/too thin/i)
 const alteredMini=makeStl([tri([0,0,5],[2,0,5],[0,2,5]),tri([0,0,7.5],[2,0,7],[0,2,7])])
 assert.throws(()=>verifyConvertedResin({sourceBytes:source,miniatureBytes:alteredMini,supportsBytes:sup,receipt}),/changed/i)
 assert.throws(()=>verifyConvertedResin({sourceBytes:source,miniatureBytes:mini,supportsBytes:sup,receipt:{...receipt,noLevelCube:false}}),/LevelCube/i)
 assert.throws(()=>verifyConvertedResin({sourceBytes:source,miniatureBytes:mini,supportsBytes:sup,receipt:{...receipt,partCount:1}}),/single welded/i)
})

test('ifs-advanced:save writes atomically and preserves existing file on cancel',async()=>{
 const dir=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'ifs-save-test-')))
 try{
   const target=path.join(dir,'existing.3mf')
   await fs.writeFile(target,'PREVIOUS_VALID')
   const handles={}
   const sender={},frame={url:'ifs://studio/index.html'}
   sender.mainFrame=frame
   let dialogBehavior='cancel'
   m.mountAdvancedResin({
     ipcMain:{handle:(k,f)=>{handles[k]=f}},
     app:{on:()=>{}},
     entry:frame.url,
     getWindow:()=>({isDestroyed:()=>false,webContents:sender}),
     dialog:{showSaveDialog:async()=>dialogBehavior==='cancel'?{canceled:true}:{canceled:false,filePath:target}},
     qualifiedWindowsRunner:{available:()=>true,choose:async()=>true,convert:async()=>{throw Error('unused')}}
   })
   const ev={sender,senderFrame:frame}
   const cancelled=await handles['ifs-advanced:save'](ev,new Uint8Array([1,2,3]),'out.3mf')
   assert.deepEqual(cancelled,{saved:false})
   assert.equal(await fs.readFile(target,'utf8'),'PREVIOUS_VALID')
   dialogBehavior='save'
   const saved=await handles['ifs-advanced:save'](ev,new Uint8Array([9,8,7]),'out.3mf')
   assert.deepEqual(saved,{saved:true,filePath:target})
   assert.deepEqual(await fs.readFile(target),Buffer.from([9,8,7]))
 }finally{await fs.rm(dir,{recursive:true,force:true})}
})
