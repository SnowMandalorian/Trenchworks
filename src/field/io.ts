import { pack, type Asset, type Library } from '../foundry/library'
import type { Request } from './field.worker'
import { validate, type Field } from './model'
export function job<T>(request: Request | { kind: 'scan'; blob: Blob; name: string }, signal: AbortSignal, progress?: (value: number) => void) {
  return new Promise<T>((ok, fail) => {
    signal.throwIfAborted()
    const worker = request.kind === 'scan'
      ? new Worker(new URL('../foundry/dense.worker.ts', import.meta.url), { type: 'module' })
      : new Worker(new URL('./field.worker.ts', import.meta.url), { type: 'module' })
    let active = true
    function stop() {
      active = false
      signal.removeEventListener('abort', cancel)
      worker.terminate()
    }
    function cancel() {
      stop()
      fail(signal.reason)
    }
    signal.addEventListener('abort', cancel, { once: true })
    worker.onmessage = ({ data }) => {
      if (!active) return
      if (data.progress !== undefined) {
        progress?.(data.progress)
        return
      }
      stop()
      if (data.error) fail(Error(data.error))
      else ok(request.kind === 'scan' ? data.result : data.value)
    }
    worker.onmessageerror = () => { stop(); fail(Error("Unreadable worker response.")) }
    worker.onerror = (e) => {
      stop()
      fail(Error(e.message || 'Field worker failed.'))
    }
    try {
      worker.postMessage(request)
    } catch (e) {
      stop()
      fail(e)
    }
  })
}
// A field envelope wraps an ordinary v1 mesh library, never dense references.
export async function bundle(db: Library, f: Field, rows: Asset[]) {
  const ids = new Set(validate(f).items.map((i) => i.asset))
  const used = rows.filter((a) => ids.has(a.id))
  if (used.length !== ids.size) throw Error('Missing placements.')
  const bytes = new TextEncoder().encode(JSON.stringify(f))
  const prefix = new DataView(new ArrayBuffer(4))
  prefix.setUint32(0, bytes.byteLength, true)
  return new Blob([prefix.buffer, bytes, await pack(db, used)])
}
export async function envelope(blob: Blob) {
  const size = new DataView(await blob.slice(0, 4).arrayBuffer()).getUint32(0, true)
  if (!size || size > 2 * 1024 * 1024 || size + 4 >= blob.size)
    throw Error('Invalid .field header.')
  const field = validate(JSON.parse(await blob.slice(4, 4 + size).text()))
  return { field, archive: blob.slice(4 + size) }
}
