import Module from 'manifold-3d'
import wasmUrl from 'manifold-3d/manifold.wasm?url'
import { ingest, MeshCache, unpack, openLibrary, type Listing, type Classification } from './library'
import { apply, type Op } from './operations'
import { resolveParts, parseScene, scatter, publish, withChassis, type Scene } from './scene'
import { decode, type Mesh } from './mesh'
import { buildTile } from '../geometry/buildTile'
import { encodeMesh } from '../geometry/binaryStl'
export type Job =
  | { action: 'inspect'; file: File; info: Partial<Listing> }
  | { action: 'restore'; file: Blob }
  | { action: 'preview'; asset: string }
  | { action: 'edit'; asset: string; op: Op; tool?: string; title: string }
  | { action: 'scene'; scene: Scene; export?: Classification | 'project' }
  | { action: 'scatter'; scene: Scene; asset: string; seed: number; count: number }
const progress = (progress: string) => self.postMessage({ progress })
async function execute(j: Job) {
  if (j.action === 'inspect') return (await ingest(j.file.name, j.file, j.info)).asset
  if (j.action === 'restore') {
    const result = await unpack(j.file, progress)
    if (result.scene !== undefined) {
      const ids = new Set(result.entries.map((e) => e.asset.id))
      const scene = parseScene(result.scene)
      for (const n of scene.nodes)
        if (n.asset && !ids.has(n.asset)) throw Error('Archive missing ' + n.asset)
    }
    return result
  }
  const lib = await openLibrary()
  try {
    const cache = new MeshCache()
    async function load(id: string) {
      const hit = cache.get(id)
      if (hit) return hit
      const a = await lib.lookup(id)
      if (!a) throw Error('Missing library item: ' + id)
      progress('Loading ' + a.title)
      const mesh = await decode(a.file, await (await lib.file(a)).arrayBuffer())
      cache.put(id, mesh)
      return mesh
    }
    // Both IndexedDB reads must finish before the finally block closes this connection.
    if (j.action === 'preview') return await load(j.asset)
    const api = await Module({ locateFile: () => wasmUrl })
    api.setup()
    if (j.action === 'edit') {
      const parents = j.tool ? [j.asset, j.tool] : [j.asset]
      const [first, ...tools] = await Promise.all(parents.map(load))
      progress('Applying ' + j.op.kind)
      const mesh = apply(api, first, j.op, tools)
      const blob = new Blob([encodeMesh(mesh)])
      const { asset } = await ingest(
        j.title + '.stl',
        blob,
        { title: j.title, category: 'salvage' },
        parents,
        JSON.stringify(j.op),
      )
      return { asset, blob, mesh }
    }
    const s = parseScene(JSON.stringify(j.scene))
    const assets = new Map<string, Mesh>()
    let faces = 0
    for (const n of s.nodes)
      if (n.asset) {
        if (!assets.has(n.asset)) assets.set(n.asset, await load(n.asset))
        if ((faces += assets.get(n.asset)!.indices.length / 3) > 450000)
          throw Error('Split assembly into smaller scenes.')
      }
    if (j.action === 'scatter') {
      if (!assets.has(j.asset)) assets.set(j.asset, await load(j.asset))
      return scatter(s, assets, j.asset, j.count, j.seed)
    }
    const parts = resolveParts(s, assets)
    progress(j.export ? 'Validating ' + j.export : 'Building scene')
    if (j.export) return publish(api, s, parts, j.export)
    return s.mode === 'free'
      ? parts.map((p) => p.mesh)
      : [withChassis(s, parts, (t) => buildTile(api, t))]
  } finally {
    lib.db.close()
  }
}
self.onmessage = async ({ data }: MessageEvent<Job>) => {
  try {
    const value = await execute(data)
    const transfer: Transferable[] = []
    function buffers(m: Mesh) {
      transfer.push(m.positions.buffer, m.indices.buffer)
    }
    if (Array.isArray(value)) value.forEach(buffers)
    else if ('positions' in value) buffers(value)
    else if ('mesh' in value) buffers(value.mesh)
    else if ('bytes' in value) transfer.push(value.bytes)
    self.postMessage({ value }, { transfer })
  } catch (e) {
    self.postMessage({ error: String(e) })
  }
}
