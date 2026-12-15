import { checkRequest, verifyPartSourceHashes } from './geometryContract'
import { readSource } from './geometryTopology'
import { solveSlide, type SlideJob } from './slideJob'

self.onmessage = async ({ data }: MessageEvent<SlideJob>) => {
  try {
    let remaining = 3_000_000
    const result = await solveSlide(data, async ({ piece, blob }) => {
      if (!blob || blob.size > 55_002_688) throw Error('A source is missing or too large for a full check.')
      const part = { ...piece, bytes: await blob.arrayBuffer() }
      checkRequest({ kind: 'export', parts: [part] })
      await verifyPartSourceHashes([part])
      const mesh = await readSource(part.bytes)
      remaining -= mesh.indices.length / 3
      if (remaining < 0) throw Error('Too many nearby triangles. Move unrelated pieces aside.')
      return mesh
    })
    self.postMessage({ result })
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message : 'Could not verify these originals.' })
  }
}
