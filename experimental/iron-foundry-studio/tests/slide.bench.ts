// Optional private benchmark. Pass the three role-named STL pairs described in TERRAIN.md.
// No results, source bytes or paths are written to the repository.
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { digest } from '../../../src/foundry/mesh'
import { readSource } from '../geometryTopology'
import { solveSlide, type Source } from '../slideJob'
import type { Piece } from '../terrain'

const folder = process.env.ASSEMBLY_DIR
if (!folder) throw Error('Set ASSEMBLY_DIR to a folder of private copies.')
async function source(name: string, position: Piece['position']): Promise<Source> {
  const buffer = Uint8Array.from(readFileSync(join(folder!, name + '.stl'))).buffer
  const hash = await digest(buffer)
  return {
    name,
    blob: new Blob([buffer]),
    piece: { id: name, hash, position, scale: 1, rotation: 0, mirror: false },
  }
}
for (const [a, b, position, expected, automatic] of [
  ['Planks', 'Boards', [51, 0, 0], 1, true],
  ['Corridor', 'Metal', [76, 0, 0], 1, true],
  ['Plain', 'Niches', [61.296, 0, -63.01], 1.11347253, false],
] as [string, string, Piece['position'], number, boolean][]) {
  const target = await source(a, [0, 0, 0]),
    moving = await source(b, position)
  const before = structuredClone(moving.piece)
  const start = performance.now()
  const hit = await solveSlide(
    { moving, target, nearby: [], direction: '-X', automatic },
    async ({ piece, blob }) => {
      const bytes = await blob.arrayBuffer()
      assert.equal(await digest(bytes), piece.hash)
      return readSource(bytes)
    },
  )
  assert.deepEqual(before, moving.piece)
  assert.ok(Math.abs(hit.distance - expected) < 1e-6)
  assert.equal(hit.face, automatic)
  console.log(a, b, {
    mm: hit.distance,
    ms: Math.round(performance.now() - start),
    peakProcessKiB: process.resourceUsage().maxRSS,
  })
}
