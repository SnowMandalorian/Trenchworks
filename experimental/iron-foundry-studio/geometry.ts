import { checkRequest, type GeometryRequest } from './geometryContract'
export { STUDIO_SOLID_FACES, type GeometryRequest, type GeometryPart } from './geometryContract'

// One disposable worker per operation. Input buffers are cloned, never detached.
export async function runGeometry(request: GeometryRequest, signal?: AbortSignal, report?:(details:Record<string,number>)=>void): Promise<ArrayBuffer> {
  checkRequest(request)
  signal?.throwIfAborted()
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const worker = new Worker(new URL('./geometry.worker.ts', import.meta.url), { type: 'module' })
    const watchdog = setTimeout(() => fail(Error('Geometry timed out. Split the job into smaller parts.')), 120_000)
    function close() {
      clearTimeout(watchdog)
      signal?.removeEventListener('abort', abort)
      worker.terminate()
    }
    function fail(error: unknown) {
      close()
      reject(error)
    }
    function abort() {
      fail(signal?.reason ?? new DOMException('Geometry cancelled.', 'AbortError'))
    }
    signal?.addEventListener('abort', abort, { once: true })
    worker.onerror = (e) => fail(Error(e.message || 'Geometry worker failed.'))
    worker.onmessageerror = () => fail(Error('Could not read geometry result.'))
    worker.onmessage = ({ data }) => {
      if (!(data?.bytes instanceof ArrayBuffer)) return fail(Error(data?.error || 'No geometry result.'))
      close()
      if(data.details)report?.(data.details)
      resolve(data.bytes)
    }
    try {
      worker.postMessage(request)
    } catch (error) {
      fail(error)
    }
  })
}
