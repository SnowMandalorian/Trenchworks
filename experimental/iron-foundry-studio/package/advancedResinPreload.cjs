'use strict'
const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('ifsAdvancedResin',Object.freeze({
  available:()=>ipcRenderer.invoke('ifs-advanced:available'),
  choose:()=>ipcRenderer.invoke('ifs-advanced:choose'),
  inspect:(source,hash)=>ipcRenderer.invoke('ifs-advanced:inspect',source,hash),
  reinforce:(token,plan)=>ipcRenderer.invoke('ifs-advanced:reinforce',token,plan),
  cancel:()=>ipcRenderer.invoke('ifs-advanced:cancel'),
}))
