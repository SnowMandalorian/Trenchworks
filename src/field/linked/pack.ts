import type { Layout, Placement } from './model'

export function batches(layout: Layout) {
  const groups = new Map<string, Placement[]>()
  for (const p of layout.items) {
    // Position and yaw stay in the assembly map. Print one stock orientation per variant.
    const key = JSON.stringify([p.asset, p.scale, p.mirrorX])
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(p)
  }
  return [...groups.values()]
}

export function archive(data: object, signal: AbortSignal) {
  return new Promise<Blob>((resolve, reject) => {
    signal.throwIfAborted()
    const worker = new Worker(new URL('./pack.worker.ts', import.meta.url), { type: 'module' })
    const finish = () => {
      worker.terminate()
      signal.removeEventListener('abort', stop)
      clearTimeout(timer)
    }
    const stop = () => {
      finish()
      reject(Error('Packing interrupted. No archive published.'))
    }
    const timer = setTimeout(stop, 90000)
    signal.addEventListener('abort', stop, { once: true })
    worker.onerror = stop
    worker.onmessageerror = stop
    worker.onmessage = ({ data }) => {
      finish()
      if (data.error) reject(Error(data.error))
      else resolve(new Blob([data.bytes], { type: 'application/zip' }))
    }
    try {
      worker.postMessage(data)
    } catch (e) {
      finish()
      reject(e)
    }
  })
}
