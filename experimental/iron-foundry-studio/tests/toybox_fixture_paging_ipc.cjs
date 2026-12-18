'use strict'
// Test composition only. Never imported by the packaged application or preload.
const {randomUUID}=require('node:crypto')
const {createSourceFolders}=require('../package/toyboxSources.cjs')
const PAGE=500
function mountFixturePaging({ipcMain,window,entry,profile,cap,id}){
  const service=createSourceFolders(profile,cap,{fixturePagination:true})
  let offset=0,busy=false,pending,stopped=false,done=false
  const incomplete=()=>({items:[],delivery:null,complete:false,stopped:true})
  function stop(){
    service.revokeFixtureGrant(id)
    stopped=true;pending=undefined
    return incomplete()
  }
  const calls={
    next:async()=>{
      if(stopped)return incomplete()
      if(busy||pending)throw Error('Acknowledge the previous fixture page first.')
      if(done)throw Error('Fixture delivery already ended.')
      busy=true
      try {
        const page=await service.scanPage(id,offset,PAGE)
        if(stopped)return incomplete()
        pending={delivery:randomUUID(),next:page.next,complete:page.complete}
        return {items:page.items,delivery:pending.delivery,complete:false,skipped:page.skipped}
      }finally{busy=false}
    },
    ack:delivery=>{
      if(stopped)return incomplete()
      if(typeof delivery!=='string'||!pending||pending.delivery!==delivery)
        throw Error('Unknown fixture page acknowledgment.')
      const page=pending
      pending=undefined
      if(page.next===null)done=true
      else offset=page.next
      return {complete:done&&page.complete,done}
    },
    cancel:stop,revoke:stop,
  }
  for(const [name,fn] of Object.entries(calls))ipcMain.handle('ifs-fixture-inventory:'+name,(event,...args)=>{
    if(window.isDestroyed()||event.sender!==window.webContents||
      event.senderFrame!==window.webContents.mainFrame||event.senderFrame?.url!==entry)
      throw Error('Only the fixture window can advance inventory.')
    return fn(...args)
  })
}
module.exports={mountFixturePaging}
