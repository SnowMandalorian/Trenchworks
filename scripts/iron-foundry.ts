import Module from 'manifold-3d'
import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { Builder, extract } from '../src/geometry/buildTile'
import { binaryStl, verifyStl, encodeMesh } from '../src/geometry/binaryStl'
import { ingest, pack, type Entry, type Library } from '../src/foundry/library'
import { apply, type Op } from '../src/foundry/operations'
import { blank, resolveParts, publish, parseScene } from '../src/foundry/scene'
import { restoreProject } from '../src/workers/restoreProject'
import type { Mesh } from '../src/foundry/mesh'
import { unzipSync } from 'fflate'
const api = await Module()
api.setup()
const root = 'examples/iron-foundry/'
function save(file: string, data: ArrayBuffer) {
  writeFileSync(root + file, new Uint8Array(data))
}
// Original engineering fixture: damaged retaining wall on an oversize plinth and a detached pier.
function fixture() {
  const b = new Builder(api)
  try {
    const blocks = [
      b.box(-25, -9, 0, 50, 18, 3),
      b.box(32, -4, 0, 8, 8, 18),
      b.box(-23, -3.6, 2, 46, 7.2, 3),
    ]
    for (const [i, h] of [23, 20, 15, 11, 6, 9, 14, 18, 24].entries()) {
      const x = -22.5 + i * 5,
        d = 5 + (i % 3) * 0.45
      blocks.push(b.box(x, -2, 2, 5, 4, h))
      for (let z = 2; z < h + 2; z += 4) {
        if (h + 2 - z < 2) break
        const top = Math.min(h + 2, z + 4)
        // Taper joints to the core at 45 degrees on both sides of each course.
        const pts: [number, number, number][] = []
        for (const [alt, depth] of [
          [z, 2],
          [z + 0.95, d / 2],
          [top - 0.18, d / 2],
          [top, 2],
        ]) {
          for (const dx of [0.28, 4.72])
            for (const side of [-1, 1]) pts.push([x + dx, side * depth, alt])
        }
        blocks.push(b.keep(api.Manifold.hull(pts)))
      }
    }
    return binaryStl(extract(b.union(blocks), b), 2)
  } finally {
    b.release()
  }
}
const files = [
  'industrial-scenery/kiln-stack.stl',
  'industrial-scenery/louver-box.stl',
  'orchard-cargo/orchard-skid.stl',
  'scenic-props/cable-reel.stl',
  'scenic-props/survey-cairn.stl',
]
const stock = fixture()
save('ruin-and-pier.stl', stock)
const entries: Entry[] = [],
  meshes = new Map<string, Mesh>()
async function add(name: string, blob: Blob, parents: string[] = [], op?: Op) {
  const { asset, mesh } = await ingest(
    name,
    blob,
    { category: op ? 'salvage' : 'scenery', collections: ['Relay Works'] },
    parents,
    op && JSON.stringify(op),
  )
  entries.push({ asset, blob })
  meshes.set(asset.id, mesh)
  return asset
}
let wall = await add('ruin-and-pier.stl', new Blob([stock]))
assert.equal(wall.report.shells, 2)
const props = []
for (const f of files) props.push(await add(f.split('/')[1], new Blob([readFileSync('examples/' + f)])))
const ops: Op[] = [
  { kind: 'shell', index: 0 },
  { kind: 'cut', normal: [0, 0, 1], offset: 3.25, keep: 'positive' },
  { kind: 'center' },
  { kind: 'pose', pose: { degrees: [0, 0, 180], scale: [0.91, 0.91, 0.91] } },
]
for (const op of ops) {
  const mesh = apply(api, meshes.get(wall.id)!, op)
  wall = await add('wall-' + op.kind + '.stl', new Blob([encodeMesh(mesh)]), [wall.id], op)
}
assert.ok(wall.report.mm[0] > 35)
save('salvaged-wall.stl', binaryStl(meshes.get(wall.id)!))
const s = blank()
for (const [i, x, y, d] of [
  [-1, -17, 44, 0],
  [0, 38, 43, 0],
  [1, 16, 42, 0],
  [2, -34, -43, -12],
  [3, -10, -43, 0],
  [4, 35, -43, 12],
  [2, 12, -43, 9],
]) {
  const asset = i < 0 ? wall : props[i]
  s.nodes.push({
    key: asset.title + '-' + s.nodes.length,
    asset: asset.id,
    pose: { move: [x, y, 0], degrees: [0, 0, d] },
    zone: 'BERM_TOP',
  })
}
const text = JSON.stringify(s, null, 2)
writeFileSync(root + 'relay.scene.json', text)
const lib = {
  file: async (a: { id: string }) => entries.find((e) => a.id === e.asset.id)!.blob,
} as Library
save(
  'relay.iron',
  await (
    await pack(
      lib,
      entries.map((e) => e.asset),
      text,
    )
  ).arrayBuffer(),
)
const scene = parseScene(text),
  parts = resolveParts(scene, meshes)
for (const mode of ['strict', 'project', 'separate', 'hybrid'] as const) {
  const out = publish(api, scene, parts, mode)
  if (mode === 'strict') console.log('Fused', verifyStl(out.bytes))
  else if (mode === 'project')
    console.log(
      'Reopened',
      verifyStl(binaryStl(restoreProject(api, new TextDecoder().decode(out.bytes)).mesh)),
    )
  else
    for (const [name, b] of Object.entries(unzipSync(new Uint8Array(out.bytes))))
      if (name.endsWith('.stl'))
        console.log(
          name,
          verifyStl(Uint8Array.from(b).buffer, name.includes('props_') ? parts.length : 1),
        )
  save(out.name, out.bytes)
}
