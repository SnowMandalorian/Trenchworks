import Module from 'manifold-3d'
import wasmUrl from 'manifold-3d/manifold.wasm?url'
import { buildTile, libraryMesh, type MeshData } from '../geometry/buildTile'
import { binaryStl } from '../geometry/binaryStl'
import { LIBRARY, type Kind } from '../geometry/profile'
import type { Reply, Request } from './protocol'
const ready = Module({ locateFile: () => wasmUrl }).then((api) => {
  api.setup()
  return api
})
const send = (message: Reply, transfer: Transferable[] = []) =>
  self.postMessage(message, { transfer })
let last: { revision: number; mesh: MeshData } | undefined
self.onmessage = async (e: MessageEvent<Request>) => {
  const m = e.data
  try {
    const api = await ready
    if (m.action === 'library') {
      const items = Object.fromEntries(
        (Object.keys(LIBRARY) as Kind[]).map((k) => [k, libraryMesh(api, k)]),
      ) as Record<Kind, MeshData>
      send(
        { action: 'library', items },
        Object.values(items).flatMap((m) => [
          m.positions.buffer,
          m.indices.buffer,
        ]) as ArrayBuffer[],
      )
      return
    }
    if (last?.revision !== m.revision)
      last = { revision: m.revision, mesh: buildTile(api, m.tile) }
    if (m.action === 'build') {
      const mesh = {
        ...last.mesh,
        positions: last.mesh.positions.slice(),
        indices: last.mesh.indices.slice(),
      }
      send({ action: 'build', revision: m.revision, mesh }, [
        mesh.positions.buffer,
        mesh.indices.buffer,
      ])
    } else {
      const bytes = binaryStl(last.mesh)
      const slug = m.tile.shape
        .replace('°', '')
        .replace('’', '')
        .replaceAll(' ', '-')
      send(
        {
          action: 'export',
          revision: m.revision,
          bytes,
          name: 'Trenchworks-' + slug + '-' + m.tile.size + 'mm.stl',
        },
        [bytes],
      )
    }
  } catch (err) {
    send({
      action: 'error',
      source: m.action,
      revision: 'revision' in m ? m.revision : -1,
      message: err instanceof Error ? err.message : String(err),
    })
  }
}
