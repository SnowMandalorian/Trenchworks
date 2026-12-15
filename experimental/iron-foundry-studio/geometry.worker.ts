import Module from 'manifold-3d'
import wasmUrl from 'manifold-3d/manifold.wasm?url'
import { contact } from './contact'
import {readSource} from './geometryTopology'
import { executeGeometry,place } from './geometryCore'
import { checkRequest, verifyPartSourceHashes, type GeometryRequest } from './geometryContract'

self.onmessage = async ({ data }: MessageEvent<GeometryRequest|{kind:'contact',parts:{piece:Omit<GeometryRequest['parts'][number],'bytes'>,blob:Blob}[]}>) => {
  try {
    if(data.kind==='contact'){
      if(data.parts.length!==2||data.parts.some(({blob})=>!blob||blob.size>55_002_688))throw Error('Contact check exceeds solid limits.')
      const parts=await Promise.all(data.parts.map(async({piece,blob})=>({...piece,bytes:await blob.arrayBuffer()})))
      checkRequest({kind:'join',parts})
      await verifyPartSourceHashes(parts)
      const [a,b]=await Promise.all(parts.map(async p=>place(await readSource(p.bytes),p)))
      const api=await Module({locateFile:()=>wasmUrl})
      api.setup()
      self.postMessage(contact(api,a,b))
      return
    }
    checkRequest(data)
    await verifyPartSourceHashes(data.parts)
    const api = await Module({ locateFile: () => wasmUrl })
    api.setup()
    let details:object|undefined
    const bytes = await executeGeometry(api, data, d=>details=d)
    self.postMessage({ bytes,details }, { transfer: [bytes] })
  } catch (err) {
    self.postMessage({ error: err instanceof Error ? err.message : String(err) })
  }
}
