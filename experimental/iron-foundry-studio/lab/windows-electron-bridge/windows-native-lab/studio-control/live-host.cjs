'use strict'
// Never loaded by the normal package. Windows fixture sources and save target
// are host-owned. Table snapshots can make the pinned pair ineligible only.
const {createHash}=require('node:crypto')
const {bindJob}=require('./host-result.cjs')
const {sourceA,sourceB}=require('./synthetic_pair.cjs')
const makeEngine=require('./engine.cjs')
const hash=b=>createHash('sha256').update(b).digest('hex')
const hashes=[sourceA,sourceB].map(hash)
const prefix='ifs-win-synthetic-studio:'
const no=()=>({status:'refused'})
function attach({stage,window,ipcMain,entry,choose,observeTransport}){
  const engine=makeEngine(stage,entry)
  const wc=window.webContents
  let scene,frame,revision=-1,bound,ready,saving=false,closed=false,retired
  const current=()=>!closed&&!wc.isDestroyed()&&frame&&wc.mainFrame===frame&&frame.url===entry
  const matches=()=>scene?.parts?.every((p,i)=>p.sha256===hashes[i]&&
    p.position.every(x=>x===0)&&p.rotation===0&&p.scale===1&&!p.mirror)===true
  function revoke(){
    ready=undefined
    if(bound&&!retired){bound.revoke();retired=engine.stop().catch(()=>{})}
  }
  const methods={
    observe(raw){
      if(!raw||!Number.isSafeInteger(raw.revision)||raw.revision<revision)return no()
      const parts=raw.parts
      const rows=[]
      if(parts!==null){
        if(!Array.isArray(parts)||parts.length!==2){revoke();scene=null;return no()}
        for(const p of parts){
          if(!p||typeof p.id!=='string'||!/^[a-zA-Z0-9_-]{1,80}$/.test(p.id)||typeof p.sha256!=='string'||
            !/^[a-f0-9]{64}$/.test(p.sha256)||!Array.isArray(p.position)||p.position.length!==3||
            !Array.from(p.position).every(Number.isFinite)||!Number.isFinite(p.scale)||p.scale<=0||
            !Number.isFinite(p.rotation)||typeof p.mirror!=='boolean'){
              revoke();scene=null;return no()
            }
          rows.push({id:p.id,sha256:p.sha256,position:[...p.position],scale:p.scale,rotation:p.rotation,mirror:p.mirror})
        }
        if(rows[0].id===rows[1].id){revoke();scene=null;return no()}
      }
      const next={revision:raw.revision,parts:parts===null?null:rows}
      if(next.revision===revision&&JSON.stringify(next)!==JSON.stringify(scene)){revoke();scene=null;return no()}
      if(next.revision>revision){revoke();revision=next.revision;scene=next}
      return {status:'observed',eligible:matches()&&!bound}
    },
    async run(){
      if(bound||!matches())return no()
      const sealedFrame=frame
      bound=bindJob({jobId:engine.activeJob,readScene:()=>scene,isFrameCurrent:()=>Boolean(current()&&frame===sealedFrame)})
      try{ready=await engine.run(bound);bound.check()}catch{revoke();return no()}
      return {status:'held',receipt:ready}
    },
    async save(){
      if(!ready||saving)return no()
      const sealedFrame=frame
      saving=true
      try{
        bound.check()
        const pick=await choose()
        bound.check()
        if(pick?.canceled||pick?.filePath!==engine.destination)return no()
        // The synthetic backend is pinned to one NTFS test-file name. This
        // does not qualify arbitrary destination paths or a real selector.
        const control=await engine.save(wc,sealedFrame)
        return {status:'saved-working-copy',ntfs:control}
      }catch{return no()}
      finally{saving=false;revoke()}
    },
  }
  for(const [method,f] of Object.entries(methods))ipcMain.handle(prefix+method,async(ev,...args)=>{
    if(closed||ev.sender!==wc||!ev.senderFrame||ev.senderFrame!==wc.mainFrame||
      ev.senderFrame.url!==entry||args.length!==Number(method==='observe'))return no()
    if(!frame)frame=ev.senderFrame
    if(!current())return no()
    let result
    try{result=await f(...args)}catch{result=no();revoke()}
    observeTransport(method,result)
    return result
  })
  function invalidate(){frame=undefined;scene=undefined;revoke()}
  wc.on('did-start-navigation',invalidate)
  wc.on('render-process-gone',invalidate)
  return {destination:engine.destination,expected:engine.expected,guards:engine.guards,
    timing:engine.timing,close:async()=>{
      closed=true
      for(const method of Object.keys(methods))ipcMain.removeHandler(prefix+method)
      revoke();await retired;await engine.close()
    }}
}
module.exports={attach}
