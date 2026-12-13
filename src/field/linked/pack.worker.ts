import Module from 'manifold-3d'
import wasmUrl from 'manifold-3d/manifold.wasm?url'
import { foundation } from './foundation'
import { zipSync, strToU8 } from 'fflate'
import { bytesToHex } from '@noble/hashes/utils'
import { sha256 } from '@noble/hashes/sha256'

self.onmessage = async ({ data: { parts, base, manifest, layout } }) => {
  try {
    const files: Record<string, Uint8Array> = { 'scene.colossus.json': strToU8(layout) }
    for (const part of parts) {
      const bytes = new Uint8Array(await part.output.arrayBuffer())
      if (bytesToHex(sha256(bytes)) !== part.sha256) throw Error('Changed candidate.')
      files[part.name] = bytes
    }
    if (base) {
      const api = await Module({ locateFile: () => wasmUrl })
      api.setup()
      const result = foundation(api, base.width, base.height)
      manifest.foundation = {
        ...result,
        parts: result.parts.map(({ name, bytes, origin }) => {
          const file = 'base-' + name + '.stl'
          files[file] = new Uint8Array(bytes)
          return { file, origin, sha256: bytesToHex(sha256(files[file])) }
        }),
        mount: 'Place parts 4 mm above board datum. Glue separately. Dry fit loose key first.',
      }
    }
    files['assembly.json'] = strToU8(JSON.stringify(manifest, null, 2))
    const bytes = zipSync(files, { level: 0 })
    self.postMessage({ bytes }, { transfer: [bytes.buffer] })
  } catch (e) {
    self.postMessage({ error: String(e) })
  }
}
