import { Box3, Vector3 } from 'three'
import type { AssetData } from './assets'
import { envelope, type Piece } from './terrain'
import { wasRestingOn } from './surfacePlacement'
import type { DropJob, Source } from './slideJob'

type Assets = ReadonlyMap<string, Pick<AssetData, 'bounds' | 'name'>>
type Read = (hash: string) => Promise<Blob | undefined>
export type Landing = { z: number; onTable: boolean; face: boolean }

// Only use *source* extents to exclude distant pieces. Preview vertices
// and the cursor ray cannot establish a resting height on another model.
export function dropPlan(p: Piece, pieces: Piece[], assets: Assets) {
  if (p.group) throw Error('Move the group together or ungroup before dropping.')
  function box(q: Piece) {
    const b = assets.get(q.hash)?.bounds
    if (!b) throw Error('A piece has no source dimensions.')
    const [[x, X], [y, Y], [z, Z]] = envelope({ ...q, rotation: q.rotation % 360 },
      { low: b.min, high: b.max, ports: [] })
    if (![x, X, y, Y, z, Z].every(Number.isFinite)) throw Error('Invalid placement.')
    return new Box3(new Vector3(x, y, z), new Vector3(X, Y, Z))
  }
  const footprint = box(p)
  const prior = pieces.find(q => q.id === p.id)
  const previous = prior && box(prior)
  const nearby = []
  for (const q of pieces) {
    if (p.id === q.id) continue
    const b = box(q)
    // Same conservative broad-phase padding as inPath. The worker never
    // treats it as clearance or accepts a negative final separation.
    if (b.min.x > footprint.max.x + 1e-7 || b.max.x < footprint.min.x - 1e-7 ||
        b.min.y > footprint.max.y + 1e-7 || b.max.y < footprint.min.y - 1e-7) continue
    nearby.push({ piece: q, above: !!previous && wasRestingOn(b, previous) })
    if (nearby.length > 24) throw Error('Too many nearby pieces for a checked drop.')
  }
  return { nearby, z: -assets.get(p.hash)!.bounds.min[2] * p.scale }
}

export function checkDrop(p: Piece, plan: ReturnType<typeof dropPlan>, assets: Assets,
  read: Read, signal: AbortSignal): Promise<Landing> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted()
    const worker = new Worker(new URL('./slide.worker.ts', import.meta.url), { type: 'module' })
    const timeout = setTimeout(() => fail('Drop check timed out.'), 60000)
    const abort = () => fail('Drop cancelled.')
    function close() {
      clearTimeout(timeout)
      signal.removeEventListener('abort', abort)
      worker.onmessage = worker.onerror = worker.onmessageerror = null
      worker.terminate()
    }
    function fail(message: string) {
      close()
      reject(Error(message))
    }
    signal.addEventListener('abort', abort, { once: true })
    worker.onerror = worker.onmessageerror = () => fail('Could not check this drop.')
    worker.onmessage = ({ data }) => {
      if (!Number.isFinite(data?.result?.z)) return fail(data?.error || 'No verified landing.')
      close()
      resolve(data.result)
    }
    const blobs = new Map<string, ReturnType<Read>>()
    async function source(piece: Piece): Promise<Source> {
      if (!blobs.has(piece.hash)) blobs.set(piece.hash, read(piece.hash))
      const blob = await blobs.get(piece.hash)
      if (!blob) throw Error('Missing original.')
      return { piece, blob, name: assets.get(piece.hash)!.name }
    }
    Promise.all([source(p), ...plan.nearby.map(q => source(q.piece))])
      .then(([moving, ...others]) => {
        if (!signal.aborted) worker.postMessage({ kind: 'drop', moving,
          nearby: others.map((q, i) => ({ ...q, above: plan.nearby[i].above })) } satisfies DropJob)
      })
      .catch(() => fail('Could not read every original for this drop.'))
  })
}
