import { scan, type DenseMessage } from './dense'

function send(message: DenseMessage, transfer: Transferable[] = []) {
  self.postMessage(message, { transfer })
}

// One job per worker. Cancellation terminates this worker, including any
// outstanding slice read, without touching the ordinary geometry worker.
self.onmessage = async ({ data: { blob, name, lane } }: MessageEvent<{ blob: Blob; name: string; lane?: 'editor' }>) => {
  try {
    const result = await scan(blob, name, new AbortController().signal, (progress) =>
      send({ progress }),
      lane === 'editor' ? 'editor' : 'linked',
    )
    const { positions, indices } = result.preview
    send({ result }, [positions.buffer, indices.buffer])
  } catch (e) {
    send({ error: e instanceof Error ? e.message : String(e) })
  }
}
