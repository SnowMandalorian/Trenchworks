import Module from 'manifold-3d'
import wasmUrl from 'manifold-3d/manifold.wasm?url'
import { executeGeometry } from './geometryCore'
import { checkRequest, verifyPartSourceHashes, type GeometryRequest } from './geometryContract'

self.onmessage = async ({ data }: MessageEvent<GeometryRequest>) => {
  try {
    checkRequest(data)
    await verifyPartSourceHashes(data.parts)
    const api = await Module({ locateFile: () => wasmUrl })
    api.setup()
    const bytes = await executeGeometry(api, data)
    self.postMessage({ bytes }, { transfer: [bytes] })
  } catch (err) {
    self.postMessage({ error: err instanceof Error ? err.message : String(err) })
  }
}
