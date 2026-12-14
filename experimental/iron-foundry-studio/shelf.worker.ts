import { raster } from './shelfRaster'
self.onmessage = e => {
  const rgba = raster(e.data)
  self.postMessage(rgba, { transfer: [rgba.buffer] })
}
