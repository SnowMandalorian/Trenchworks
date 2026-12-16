'use strict'
const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('ifsAdvancedResin', Object.freeze({
  available: () => ipcRenderer.invoke('ifs-advanced:available'),
  choose: () => ipcRenderer.invoke('ifs-advanced:choose'),
  inspect: (source, hash) => ipcRenderer.invoke('ifs-advanced:inspect', source, hash),
  reinforce: (token, plan) => ipcRenderer.invoke('ifs-advanced:reinforce', token, plan),
  convert: (source, hash, name) => ipcRenderer.invoke('ifs-advanced:convert', source, hash, name),
  save: (projectBytes, suggestedName) => ipcRenderer.invoke('ifs-advanced:save', projectBytes, suggestedName),
  cancel: () => ipcRenderer.invoke('ifs-advanced:cancel'),
  onStage: cb => {
    if (typeof cb !== 'function') return () => {}
    const listener = (_e, msg) => cb(String(msg || ''))
    ipcRenderer.on('ifs-advanced:stage', listener)
    return () => ipcRenderer.removeListener('ifs-advanced:stage', listener)
  },
}))
