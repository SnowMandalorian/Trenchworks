// Blob-backed output staging. A cancel during a synchronous WASM call must
// terminate the worker itself, not just enqueue a cancel message behind it.
export function run(job,signal,progress=()=>{}) {
  return new Promise((resolve,reject)=>{
    signal.throwIfAborted()
    const worker=new Worker(new URL('./worker.mjs',import.meta.url),{type:'module'})
    const chunks=[]
    const timer=setTimeout(()=>finish(Error('Job timed out. No output was published.')),120000)
    function finish(error,result) {
      clearTimeout(timer)
      signal.removeEventListener('abort',cancel)
      worker.terminate()
      chunks.length=0
      if(error) reject(error)
      else resolve(result)
    }
    const cancel=()=>finish(new DOMException('Cancelled','AbortError'))
    signal.addEventListener('abort',cancel,{once:true})
    worker.onerror=e=>finish(Error(e.message||'Worker failed.'))
    worker.onmessageerror=()=>finish(Error('Worker reply failed.'))
    worker.onmessage=({data})=>{
      try {
        if(data.chunk) {
          chunks.push(new Blob([data.chunk]))
          worker.postMessage('continue')
        } else if(data.error) finish(Error(data.error))
        else if(data.receipt) {
          if(data.receipt.mode==='index-only') return finish(null,{receipt:data.receipt})
          const blob=new Blob(chunks,{type:'model/stl'})
          if(blob.size!==data.receipt.result.bytes) throw Error('Incomplete output.')
          finish(null,{blob,receipt:data.receipt})
        } else progress(data.read,data.total)
      } catch(e) { finish(e) }
    }
    try {worker.postMessage(job)} catch(e) {finish(e)}
  })
}
