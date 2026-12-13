import Module from 'manifold-3d'
import wasmUrl from 'manifold-3d/manifold.wasm?url'
import { editDense, type EditJob, type EditMessage } from './denseEdit'

const send = (data: EditMessage, transfer: Transferable[] = []) => self.postMessage(data, { transfer })

// One dedicated worker per attempt. Termination cancels even a synchronous
// WASM triangulation and releases all working storage without touching the scene.
self.onmessage = async ({ data }: MessageEvent<EditJob>) => {
  try {
    const api = await Module({ locateFile: () => wasmUrl })
    api.setup()
    let last = ''
    const result = await editDense(data, (...args) => api.triangulate(...args),
      new AbortController().signal, (stage, percent) => {
        if (last !== stage + percent) send({ stage, percent })
        last = stage + percent
      })
    const { positions, indices } = result.result.preview
    send({ result }, [positions.buffer, indices.buffer])
  } catch (e) {
    send({ error: e instanceof Error ? e.message : String(e) })
  }
}
