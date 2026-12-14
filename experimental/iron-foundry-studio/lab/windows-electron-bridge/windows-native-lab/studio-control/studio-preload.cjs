'use strict'
const {contextBridge,ipcRenderer}=require('electron')
const prefix='ifs-win-synthetic-studio:'
function observe(raw){
  const reject=()=>Promise.resolve({status:'refused'})
  if(!raw||!Number.isSafeInteger(raw.revision)||raw.revision<0)return reject()
  const revision=raw.revision,parts=raw.parts
  if(parts===null)return ipcRenderer.invoke(prefix+'observe',{revision,parts})
  if(!Array.isArray(parts)||parts.length!==2)return reject()
  const copy=[]
  for(const p of parts){
    if(!p||typeof p.id!=='string'||p.id.length>80||typeof p.sha256!=='string'||p.sha256.length!==64||
      !Array.isArray(p.position)||p.position.length!==3||!Array.from(p.position).every(Number.isFinite)||
      !Number.isFinite(p.rotation)||!Number.isFinite(p.scale)||typeof p.mirror!=='boolean')return reject()
    copy.push({id:p.id,sha256:p.sha256,position:[...p.position],scale:p.scale,rotation:p.rotation,mirror:p.mirror})
  }
  return ipcRenderer.invoke(prefix+'observe',{revision,parts:copy})
}
contextBridge.exposeInMainWorld('ifsWinStudioFixture',Object.freeze({
  observe,run:()=>ipcRenderer.invoke(prefix+'run'),save:()=>ipcRenderer.invoke(prefix+'save'),
}))
