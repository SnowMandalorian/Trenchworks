/** Standalone Studio: all coordinates are raw local STL millimetres, not transformed table heights. */
export type DenseAction =
  | { kind: 'cut'; z: number; keep: 'above' | 'below' }
  | { kind: 'crop'; z: number; maxZ: number }
export type WorkingCopy = {
  file: Blob
  facets: number
  sha256: string
  sourceSha256: string
  bounds: { min: [number, number, number]; max: [number, number, number] }
}
export type DenseMessage =
  | { status: string; p: number }
  | { result: WorkingCopy }
  | { error: string }

// A dedicated worker owns every allocation, including WASM and all intermediate
// blobs. No preview or partial output crosses the boundary, even on cancellation.
export function runDense(
  file: File, op: DenseAction, signal?: AbortSignal, onProgress?: (message: string, p: number) => void,
): Promise<WorkingCopy> {
  return new Promise((resolve, reject) => {
    const cancelled = () => new DOMException('Dense edit cancelled.', 'AbortError')
    if (signal?.aborted) return reject(cancelled())
    const worker = new Worker(new URL('./denseStudio.worker.ts', import.meta.url), { type: 'module' })
    const cleanup = () => {
      signal?.removeEventListener('abort', abort)
      worker.onmessage = worker.onmessageerror = worker.onerror = null
      worker.terminate()
    }
    const fail = (reason: unknown) => { cleanup(); reject(reason) }
    const abort = () => fail(cancelled())
    signal?.addEventListener('abort', abort, { once: true })
    worker.onerror = e => fail(new Error(e.message || 'The dense worker could not run.'))
    worker.onmessageerror = () => fail(new Error('Could not read the dense working copy.'))
    worker.onmessage = ({ data }: MessageEvent<DenseMessage>) => {
      try {
        if ('error' in data) return fail(new Error(data.error))
        if ('status' in data) return onProgress?.(data.status, data.p)
        onProgress?.('Working copy checked. Not print-qualified.', 1)
        cleanup()
        resolve(data.result)
      } catch (error) { fail(error) }
    }
    try { worker.postMessage({ file, op }) } catch (error) { fail(error) }
  })
}
