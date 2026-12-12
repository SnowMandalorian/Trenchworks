/** Offline qualification fixtures only. No application code or artist geometry. */
import Module from 'manifold-3d'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { Builder, extract } from '../src/geometry/buildTile'
import { binaryStl, verifyStl } from '../src/geometry/binaryStl'
const [root, out] = process.argv.slice(2)
const api = await Module()
api.setup()
const b = new Builder(api)
const sha = (v: Uint8Array) => createHash('sha256').update(v).digest('hex')
const report = JSON.parse(readFileSync(join(root, 'plinth/report.json'), 'utf8'))
const seat = report.sourceMeasurements[0]
const [w, d, h] = seat.pocketSizeMm
const [x, y, z] = report.locationKey.pocket
const [a, c, e] = report.locationKey.size
assert.deepEqual([x, y, z, a, c, e], [20.4, 8.4, 1.95, 20, 8, 1.8])
assert.deepEqual(
  [w, d, h, seat.clearancePerSideMm],
  [13.645744477768076, 8.62787353515625, 1.6, 0.2],
)
const box = b.box.bind(b)
const save = (name: string, data: ArrayBuffer, shells: number) => {
  const facets = verifyStl(data, shells),
    bytes = new Uint8Array(data)
  writeFileSync(join(out, name + '.stl'), bytes, { flag: 'wx' })
  console.log(JSON.stringify({ name, shells, facets, sha256: sha(bytes) }))
}
try {
  // Match adapter's seat at 0.4 mm total width difference (0.20 each).
  const socket = b.keep(box(0, 0, 0, w + 6, d + 6, 4 + h).subtract(box(3, 3, 4, w, d, h + 1)))
  const gauge = box(w + 14, 0, 0, w - 0.4, d - 0.4, 6)
  save('01-Seat-and-gauge', binaryStl(extract(b.union([socket, gauge]), b), 2), 2)
  const stock = box(0, 0, 0, 40, 24, 4)
  const pocket = box(20 - x / 2, 12 - y / 2, 4 - z, x, y, z + 1)
  const halves = b
    .keep(stock.subtract(pocket))
    .splitByPlane([1, 0, 0], 20)
    .map((s) => b.keep(s))
  const spaced = halves.map((s) =>
    s.boundingBox().min[0] > 10 ? b.keep(s.translate([8, 0, 0])) : s,
  )
  save(
    '02-Seam-and-key',
    binaryStl(extract(b.union([...spaced, box(14, 32, 0, a, c, e)]), b), 3),
    3,
  )
  const east = Uint8Array.from(readFileSync(join(root, 'East.stl')))
  assert.equal(sha(east), '53b3460cedba0f63c2f473a11c83f69d43926e6ec79a96d7703467fae90f7ac3')
  save('03-East', east.buffer, 1)
} finally {
  b.release()
}
