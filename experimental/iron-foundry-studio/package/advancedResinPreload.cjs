'use strict'
const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('ifsAdvancedResin',Object.freeze({
  available:()=>ipcRenderer.invoke('ifs-advanced:available'),
  choose:()=>ipcRenderer.invoke('ifs-advanced:choose'),
  inspect:(source,hash)=>ipcRenderer.invoke('ifs-advanced:inspect',source,hash),
  reinforce:(token,plan)=>ipcRenderer.invoke('ifs-advanced:reinforce',token,plan),
  cancel:()=>ipcRenderer.invoke('ifs-advanced:cancel'),
  inspectOfficial:(source,hash,opts)=>ipcRenderer.invoke('ifs-advanced:inspect-official',source,hash,opts),
  convert:(source,hash,opts)=>ipcRenderer.invoke('ifs-advanced:convert',source,hash,opts),
  save:(bytes,suggestedName)=>ipcRenderer.invoke('ifs-advanced:save',bytes,suggestedName),
  onStage:(cb)=>{
    if(typeof cb!=='function')return ()=>{}
    const handler=(_e,msg)=>cb(msg)
    ipcRenderer.on('ifs-advanced:stage',handler)
    return ()=>ipcRenderer.removeListener('ifs-advanced:stage',handler)
  },
}))

// Metadata only: Chromium grants the File. No renderer-supplied path IPC.
const { webUtils } = require('electron')
contextBridge.exposeInMainWorld('ifsLocalFile', Object.freeze({
  pathFor(file) {
    try { return webUtils.getPathForFile(file) }
    catch { return '' }
  },
}))

contextBridge.exposeInMainWorld('ifsSourceFolders',Object.freeze({
  choose:()=>ipcRenderer.invoke('ifs-source:choose'),
  list:()=>ipcRenderer.invoke('ifs-source:list'),
  scan:id=>ipcRenderer.invoke('ifs-source:scan',id),
  read:(grant,model,offset,length)=>ipcRenderer.invoke('ifs-source:read',grant,model,offset,length),
  forget:id=>ipcRenderer.invoke('ifs-source:forget',id),
}))
