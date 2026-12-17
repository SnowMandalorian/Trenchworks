// Isolated Linux-capable fixture: no Blender, licensed provider, or native Windows qualification.
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {mountAdvancedResin}=require('./advancedResinIpc.cjs')
test('synthetic Windows handler: exposes missing provider, propagates cancellation, and allows retry',async()=>{
 const platform=Object.getOwnPropertyDescriptor(process,'platform')
 const calls={},frame={url:'ifs://studio/index.html'},sender={mainFrame:frame},event={sender,senderFrame:frame}
 let available=false,simulateBlock=true,aborted=false,called=0,saveDialogs=0
 const runner={available:()=>available,choose:()=>false,inspect:async()=>{},convert:async(_bytes,_sha,_options,_emit,signal)=>{
   called++
   if(!available)throw Error('fixture: provider unavailable')
   if(!simulateBlock)return {fixture:'retry'}
   return new Promise((_,reject)=>signal.addEventListener('abort',()=>{aborted=true;reject(Error('fixture: cancelled'))},{once:true}))
 }}
 try{
   Object.defineProperty(process,'platform',{value:'win32',configurable:true})
   mountAdvancedResin({ipcMain:{handle:(key,fn)=>calls[key]=fn},dialog:{showSaveDialog:()=>{saveDialogs++;throw Error('not expected')}},app:{on(){}},entry:frame.url,getWindow:()=>({isDestroyed:()=>false,webContents:sender}),qualifiedWindowsRunner:runner})
 }finally{Object.defineProperty(process,'platform',platform)}
 const invoke=(action,...args)=>calls['ifs-advanced:'+action](event,...args)
 const source=new Uint8Array(134),hash='a'.repeat(64)
 assert.equal(invoke('available'),false)
 await assert.rejects(invoke('convert',source,hash),/fixture: provider unavailable/)
 available=true
 const going=invoke('convert',source,hash)
 assert.throws(()=>invoke('convert',source,hash),/Finish or cancel/)
 assert.equal(invoke('cancel'),true)
 await assert.rejects(going,/fixture: cancelled/)
 assert.equal(aborted,true)
 simulateBlock=false
 assert.deepEqual(await invoke('convert',source,hash),{fixture:'retry'})
 assert.equal(called,3);assert.equal(saveDialogs,0)
})
