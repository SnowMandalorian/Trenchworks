import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { scanFile } from '../asset-worker'
import { PREVIEW_LIMIT } from '../previewCluster'
import { raster } from '../shelfRaster'

// Two thin, open square sheets with a real square aperture. A bounding box
// would cover the opening and a facet reservoir would leave random holes.
function sheets() {
  const count = 4 * (320 * 320 - 80 * 80)
  const bytes = new ArrayBuffer(84 + count * 50)
  const dst = new DataView(bytes)
  dst.setUint32(80, count, true)
  let offset = 96
  for (const z of [0, .125]) for (let y = -160; y < 160; y++) for (let x = -160; x < 160; x++) {
    if (x >= -40 && x < 40 && y >= -40 && y < 40) continue
    for (const [u, v, sign] of [[x, y, 1], [x+1, y+1, -1]]) {
      const points = [u,v,z, u+sign,v,z, u,v+sign,z]
      for (let j = 0; j < 9; j++) dst.setFloat32(offset + 4 * j, points[j], true)
      offset += 50
    }
  }
  return bytes
}

test('dense proxy covers both thin sheets without sealing the opening or sampling holes', async () => {
  const bytes = sheets()
  const source = new File([bytes], 'aperture.stl')
  const progress: number[] = []
  const a = await scanFile(source, p => progress.push(p))
  assert.deepEqual(a.bounds, { min: [-160,-160,0], max: [160,160,.125] })
  assert.equal(a.triangles, 384_000)
  assert.equal(a.hash, createHash('sha256').update(new Uint8Array(bytes)).digest('hex'))
  assert.deepEqual(a.bytes, bytes)
  assert(progress.some(p => p > .8) && progress.every((p,i) => !i || p >= progress[i-1]))
  assert(a.preview.length > 0 && a.preview.length <= PREVIEW_LIMIT * 9 && a.preview.length % 9 === 0)
  assert.deepEqual(a.preview, (await scanFile(source, () => {})).preview)
  const area = [0, 0]
  const p = a.preview
  for (let k = 0; k < p.length; k += 9) {
    const layer = p[k+2] === 0 ? 0 : 1
    assert.equal(p[k+2], layer * .125)
    assert.equal(p[k+5], p[k+2])
    assert.equal(p[k+8], p[k+2])
    const twice = (p[k+3]-p[k]) * (p[k+7]-p[k+1]) - (p[k+4]-p[k+1]) * (p[k+6]-p[k])
    assert(twice > 0)
    area[layer] += twice / 2
  }
  for (const value of area) assert(Math.abs(value / 96_000 - 1) < .01)
  const pixels = raster(a)
  const alpha = (x: number, y: number) => pixels[(y * 384 + x) * 4 + 3]
  assert.equal(alpha(192,108), 0)
  // Broad faces of the model must remain usable as continuous visual targets.
  for (let x = 255; x < 285; x++) for (let y = 102; y < 114; y++) assert.equal(alpha(x,y),255)
})
