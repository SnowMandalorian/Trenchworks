import { checkRequest, verifyPartSourceHashes } from './geometryContract'
import { readSource } from './geometryTopology'
import { solveDrop, solveSlide, type DropJob, type SlideJob, type Source } from './slideJob'

self.onmessage = async ({ data }: MessageEvent<SlideJob | DropJob>) => {
  try {
    let remaining = 3_000_000
    const load = async ({ piece, blob }: Source) => {
      if (!blob || blob.size > 55_002_688) throw Error('A source is missing or too large for a full check.')
      const part = { ...piece, bytes: await blob.arrayBuffer() }
      checkRequest({ kind: 'export', parts: [part] })
      await verifyPartSourceHashes([part])
      const mesh = await readSource(part.bytes)
      remaining -= mesh.indices.length / 3
      if (remaining < 0) throw Error('Too many nearby triangles. Move unrelated pieces aside.')
      return mesh
    }
    const result = 'kind' in data ? await solveDrop(data, load) : await solveSlide(data, load)
    self.postMessage({ result })
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message : 'Could not verify these originals.' })
  }
}
