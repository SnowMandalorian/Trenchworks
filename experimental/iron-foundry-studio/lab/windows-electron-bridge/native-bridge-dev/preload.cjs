'use strict'
const {contextBridge,ipcRenderer} = require('electron')
let sending = false
function append(slot,offset,bytes) {
  // Chromium would otherwise copy an unbounded renderer buffer before main
  // could reject it. Main independently checks cap, phase, slot and offset.
  if (sending || !(bytes instanceof ArrayBuffer) || !bytes.byteLength || bytes.byteLength > 1024**2)
    return Promise.reject(Error('Invalid or overlapping join upload chunk.'))
  sending = true
  return ipcRenderer.invoke('ifs-lab:append',slot,offset,bytes).finally(() => { sending = false })
}
// Intentionally no generic send/invoke, paths, shell, env, spawn, or host files.
contextBridge.exposeInMainWorld('ifsJoinLab', Object.freeze({
  start: () => ipcRenderer.invoke('ifs-lab:start'),
  append,
  execute: () => ipcRenderer.invoke('ifs-lab:execute'),
  next: () => ipcRenderer.invoke('ifs-lab:next'),
  stop: () => ipcRenderer.invoke('ifs-lab:stop'),
}))
