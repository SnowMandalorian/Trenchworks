import { MeshoptSimplifier as simplify } from 'meshoptimizer'
import { scan } from './dense'
import { ingest, type Asset, type Listing } from '../foundry/library'
import { decode, type Mesh } from '../foundry/mesh'
import { encodeMesh } from '../geometry/binaryStl'
import { anchor } from './model'

export type Request =
  | { kind: 'scan'; blob: Blob; name: string }
  | { kind: 'preview'; blob: Blob; asset: Asset }
  | { kind: 'copy'; mesh: Mesh; hash: string; name: string; info: Partial<Listing> }
async function processJob(j: Request) {
  if (j.kind === 'scan')
    return scan(j.blob, j.name, new AbortController().signal, (progress) =>
      self.postMessage({ progress }),
    )
  if (j.kind === 'copy') {
    if (!j.mesh.indices.length) throw Error('No usable preview triangles.')
    const blob = new Blob([encodeMesh(j.mesh)])
    const { asset } = await ingest(
      'Reduced-' + j.name,
      blob,
      { ...j.info, title: 'Reduced · ' + j.name, classification: 'unqualified' },
      ['sha256-' + j.hash],
      JSON.stringify({ method: 'grid-88-reservoir-100000-v1', faces: j.mesh.indices.length / 3 }),
    )
    return { asset, blob }
  }
  const { positions, indices } = await decode(j.asset.file, await j.blob.arrayBuffer())
  await simplify.ready
  const simplified =
    indices.length > 24000 ? simplify.simplify(indices, positions, 3, 24000, 0.08)[0] : indices
  const ix = simplified.length ? simplified : indices
  const pivot = anchor(j.asset)
  const ids = new Map<number, number>(),
    xyz: number[] = []
  const mapped = ix.map((index) => {
    let v = ids.get(index)
    if (v === undefined) {
      v = ids.size
      ids.set(index, v)
      for (let k = 0; k < 3; k++) xyz.push(positions[3 * index + k] - pivot[k])
    }
    return v
  })
  return { indices: mapped, positions: new Float32Array(xyz) }
}
self.onmessage = async ({ data }: MessageEvent<Request>) => {
  try {
    self.postMessage({ value: await processJob(data) })
  } catch (e) {
    self.postMessage({ error: String(e) })
  }
}
