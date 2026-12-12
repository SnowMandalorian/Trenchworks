import { scan, type DenseMessage } from './dense'

function send(message: DenseMessage, transfer: Transferable[] = []) {
  self.postMessage(message, { transfer })
}

// One job per worker. Cancellation terminates this worker, including any
// outstanding slice read, without touching the ordinary geometry worker.
self.onmessage = async ({ data: { blob, name } }: MessageEvent<{ blob: Blob; name: string }>) => {
  try {
    const result = await scan(blob, name, new AbortController().signal, (progress) =>
      send({ progress }),
    )
    const { positions, indices } = result.preview
    send({ result }, [positions.buffer, indices.buffer])
  } catch (e) {
    send({ error: e instanceof Error ? e.message : String(e) })
  }
}
