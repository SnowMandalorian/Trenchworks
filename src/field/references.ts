import type { Reference } from '../foundry/dense'

// Keep references outside the ordinary library so they cannot enter CSG,
// guided projects, v1 archives or the qualified export path.
export function referenceStore(name = 'IronFoundry-references-1') {
  return new Promise<IDBDatabase>((ok, fail) => {
    const r = indexedDB.open(name, 1)
    r.onupgradeneeded = () => {
      r.result.createObjectStore('info')
      r.result.createObjectStore('originals')
    }
    r.onsuccess = () => ok(r.result)
    r.onerror = () => fail(r.error)
  })
}
function read<T>(req: IDBRequest<T>) {
  return new Promise<T>((ok, fail) => {
    req.onsuccess = () => ok(req.result)
    req.onerror = () => fail(req.error)
  })
}
export const references = (db: IDBDatabase): Promise<Reference[]> =>
  read(db.transaction('info').objectStore('info').getAll())
export async function original(db: IDBDatabase, ref: Reference) {
  const b: Blob = await read(db.transaction('originals').objectStore('originals').get(ref.hash))
  if (!b || b.size !== ref.size) throw Error('Missing local source. Reimport the original STL.')
  return b
}
export async function retain(db: IDBDatabase, ref: Reference, blob: Blob, signal: AbortSignal) {
  signal.throwIfAborted()
  if (blob.size !== ref.size) throw Error('Size changed.')
  if (
    (await read(db.transaction('originals').objectStore('originals').getKey(ref.hash))) !==
    undefined
  )
    return
  const estimate = await navigator.storage?.estimate?.().catch(() => undefined)
  if (estimate?.quota !== undefined && estimate.quota - (estimate.usage ?? 0) < blob.size)
    throw Error('Storage quota too small for this original. Free local space and retry.')
  signal.throwIfAborted()
  return new Promise<void>((ok, fail) => {
    const tx = db.transaction(['info', 'originals'], 'readwrite')
    const cancel = () => {
      try {
        tx.abort()
      } catch {
        /* already committed */
      }
    }
    signal.addEventListener('abort', cancel, { once: true })
    tx.oncomplete = () => {
      signal.removeEventListener('abort', cancel)
      ok()
    }
    tx.onabort = () => {
      signal.removeEventListener('abort', cancel)
      fail(signal.reason ?? tx.error ?? Error('Reference storage aborted. Check free space.'))
    }
    const originals = tx.objectStore('originals'),
      check = originals.getKey(ref.hash)
    check.onsuccess = () => {
      if (check.result === undefined) {
        originals.add(blob, ref.hash)
        tx.objectStore('info').add(ref, ref.hash)
      }
    }
  })
}
