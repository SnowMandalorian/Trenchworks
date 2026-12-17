import type { ToyboxMeta } from './toyboxStorage'
export type AssetData = {
  toybox?: ToyboxMeta
  name: string
  catalog?: { title?: string; category?: string; tags: string[]; collections: string[] }
  creator?:string
  sourceUrl?:string
  edit?:{kind:string;parents:string[];recipe:string}
  hash: string
  /** Original file, not a re-serialization. Never transfer this buffer to another worker without copying. */
  bytes: ArrayBuffer
  /** Z-up XYZ triangles. For display only; may omit facets. */
  preview: Float32Array
  triangles: number
  /** Bounds of ALL source vertices, not just the display sample. */
  bounds: { min: [number, number, number]; max: [number, number, number] }
}

export type AssetMessage =
  | { kind: 'progress'; value: number }
  | { kind: 'done'; asset: AssetData }
  | { kind: 'error'; message: string }

/** A job owns its worker, so cancelling during a read, scan or digest cannot affect other imports. */
export function inspectAsset(
  file: File,
  onProgress?: (p: number) => void,
  signal?: AbortSignal,
): Promise<AssetData> {
  return new Promise((resolve, reject) => {
    const cancelled = () => new DOMException('STL import cancelled', 'AbortError')
    if (signal?.aborted) return reject(cancelled())
    const worker = new Worker(new URL('./asset-worker.ts', import.meta.url), { type: 'module' })
    const cleanup = () => {
      signal?.removeEventListener('abort', abort)
      worker.onmessage = worker.onerror = worker.onmessageerror = null
      worker.terminate()
    }
    const fail = (reason: unknown) => { cleanup(); reject(reason) }
    const abort = () => fail(cancelled())
    signal?.addEventListener('abort', abort, { once: true })
    worker.onerror = e => fail(new Error(e.message || 'Could not start the STL worker.'))
    worker.onmessageerror = () => fail(new Error('Could not read the STL worker response.'))
    worker.onmessage = ({ data }: MessageEvent<AssetMessage>) => {
      try {
        if (data.kind === 'error') return fail(new Error(data.message))
        if (data.kind === 'progress') return onProgress?.(data.value)
        onProgress?.(1)
        cleanup()
        resolve(data.asset)
      } catch (error) { fail(error) }
    }
    try {
      onProgress?.(0)
      if (!signal?.aborted) worker.postMessage(file)
    } catch (error) { fail(error) }
  })
}
