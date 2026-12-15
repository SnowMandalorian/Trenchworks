import { analyse } from './terrain'
import { digest } from '../../src/foundry/mesh'
self.onmessage = async ({ data }) => {
  try {
    const bytes = await (data.blob as Blob).arrayBuffer()
    if ((await digest(bytes)) !== data.hash) throw Error('Original checksum mismatch.')
    self.postMessage({ terrain: await analyse(bytes) })
  } catch (e) {
    self.postMessage({ error: String(e) })
  }
}
