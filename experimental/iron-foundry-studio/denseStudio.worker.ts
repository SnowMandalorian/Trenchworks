import Module from 'manifold-3d'
import wasmUrl from 'manifold-3d/manifold.wasm?url'
import { scan } from './dense-kernel/dense'
import { editDense, planesFor, viewOnly } from './dense-kernel/denseEdit'
import type { DenseAction, DenseMessage } from './denseRun'
import { sourceOp, workingCopy } from './denseScreen'

const send = (data: DenseMessage) => self.postMessage(data, { transfer: [] })
self.onmessage = async ({ data }: MessageEvent<{ file: File; op: DenseAction }>) => {
  const { file, op: action } = data
  const signal = new AbortController().signal
  try {
    let last = -1
    const progress = (status: string, percent: number) => {
      if (percent <= last) return
      last = percent
      send({ status, p: percent / 100 })
    }
    progress('Reading local Z coordinates and original SHA-256', 0)
    // Default linked mode deliberately retains Studio's 256 MiB/5M source limits.
    const { meta: source } = await scan(file, file.name, signal,
      p => progress('Reading local Z coordinates and original SHA-256', Math.floor(p * 0.17)))
    const problem = viewOnly(source)
    if (problem) throw new Error(problem)
    const op = sourceOp(action, source)
    planesFor(op, source)
    const api = await Module({ locateFile: () => wasmUrl })
    api.setup()
    const edit = await editDense({ file, source, op }, (...args) => api.triangulate(...args),
      signal, (status, p) => progress(status, 18 + Math.floor(p * 0.81)))
    send({ result: workingCopy(source, edit) })
  } catch (e) { send({ error: e instanceof Error ? e.message : 'Dense edit refused.' }) }
}
