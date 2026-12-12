import type { Asset, Listing, Library } from './library'
import { MAX_BYTES } from './mesh'
export function run<T>(
  job: import('./foundry.worker').Job,
  signal: AbortSignal,
  progress: (s: string) => void,
) {
  return new Promise<T>((ok, no) => {
    signal.throwIfAborted()
    const worker = new Worker(new URL('./foundry.worker.ts', import.meta.url), { type: 'module' })
    function stop() {
      worker.terminate()
      signal.removeEventListener('abort', cancel)
    }
    function cancel() {
      stop()
      no(Error('Cancelled. Completed assets are saved.'))
    }
    signal.addEventListener('abort', cancel, { once: true })
    worker.onerror = (e) => {
      stop()
      no(Error(e.message || 'Geometry worker failed.'))
    }
    worker.onmessage = ({ data }) => {
      if (data.progress) {
        progress(data.progress)
        return
      }
      stop()
      if (data.error) no(Error(data.error))
      else ok(data.value)
    }
    try {
      worker.postMessage(job)
    } catch (e) {
      stop()
      no(e)
    }
  })
}
export async function batch(
  lib: Library,
  files: File[],
  info: Partial<Listing>,
  signal: AbortSignal,
  progress: (s: string) => void,
) {
  const results: Asset[] = [],
    errors: string[] = [],
    seen = new Set((await lib.list()).map((a) => a.id))
  let duplicates = 0
  for (const [i, file] of files.entries()) {
    signal.throwIfAborted()
    const prefix = i + 1 + ' / ' + files.length + ' · ' + file.name
    progress(prefix)
    try {
      if (file.size > MAX_BYTES || !/[.](stl|glb)$/i.test(file.name))
        throw Error('Expected STL or embedded GLB up to 24 MiB.')
      const blob = new File([await file.arrayBuffer()], file.name)
      const asset = await run<Asset>({ action: 'inspect', file: blob, info }, signal, (s) =>
        progress(prefix + ' · ' + s),
      )
      signal.throwIfAborted()
      if (seen.has(asset.id)) duplicates++
      await lib.add([{ asset, blob }])
      seen.add(asset.id)
      results.push(asset)
    } catch (e) {
      if (signal.aborted) throw e
      errors.push(file.name + ' · ' + String(e))
    }
  }
  return { results, errors, duplicates }
}
