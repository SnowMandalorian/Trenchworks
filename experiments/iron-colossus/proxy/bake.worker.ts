import { bake, type BakeJob } from './bake'

self.onmessage = async ({ data }: MessageEvent<BakeJob>) => {
  try {
    const value = await bake(data, (progress) => self.postMessage({ progress }))
    self.postMessage({ value })
  } catch (err) {
    self.postMessage({ error: String(err) })
  }
}
