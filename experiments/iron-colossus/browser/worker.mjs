import Module from 'manifold-3d'
import wasmUrl from 'manifold-3d/manifold.wasm?url'
import { execute } from './engine.mjs'

async function api() {
  const mod=await Module({locateFile:()=>wasmUrl})
  mod.setup()
  return mod
}

self.onmessage=async ({data})=>{
  // Acknowledge each transferred block before computing the next. The client
  // never needs a full JS output buffer, and never publishes a partial file.
  function emit(chunk) {
    return new Promise((resolve,reject)=>{
      self.onmessage=resolve
      self.postMessage({chunk},[chunk])
      if(chunk.byteLength!==0) reject(Error('Transfer failed to detach output buffer.'))
    })
  }
  try {
    const receipt=await execute(data,api,emit,(read,total)=>self.postMessage({read,total}))
    self.postMessage({receipt})
  } catch(e) {
    self.postMessage({error:e instanceof Error?e.message:String(e)})
  }
}
