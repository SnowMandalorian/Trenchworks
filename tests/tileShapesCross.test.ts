import {test} from 'node:test'
import assert from 'node:assert/strict'
import Module from 'manifold-3d'
import {readFileSync} from 'node:fs'
import {fourWayCross} from '../src/geometry/shapePrototypes/fourWayCross'
import {binaryStl,verifyStl} from '../src/geometry/binaryStl'
import {buildTile} from '../src/geometry/buildTile'
import {initialTile} from '../src/geometry/profile'
const api=await Module(); api.setup()
function facets(data: ArrayBuffer) {
  const v = new DataView(data)
  return Array.from({ length: v.getUint32(80, true) }, (_, i) =>
    [0, 1, 2].map((j) =>
      [0, 1, 2].map((k) => v.getFloat32(96 + i * 50 + j * 12 + k * 4, true)),
    ),
  )
}
// Cancel internal triangulation edges. Canonicalize collinear segments so
// triangulation changes away from the seam cannot change the comparison.
function faceLoops(data: ArrayBuffer, x: number, axis = 0) {
  const edges = new Map<string, [string, string]>()
  for (const tri of facets(data).filter((t) => t.every((p) => p[axis] === x))) {
    const ids = tri.map((p) =>
      p
        .filter((_, i) => i !== axis)
        .map((n) => Number(n.toFixed(4)))
        .join(','),
    )
    for (let i = 0; i < 3; i++) {
      const a = ids[i],
        b = ids[(i + 1) % 3],
        key = [a, b].sort().join('|')
      if (edges.has(key)) edges.delete(key)
      else edges.set(key, [a, b])
    }
  }
  const adj = new Map<string, string[]>()
  for (const [a, b] of edges.values())
    for (const [u, v] of [
      [a, b],
      [b, a],
    ])
      adj.set(u, [...(adj.get(u) ?? []), v])
  const loops: number[][][] = []
  while (adj.size) {
    const start = adj.keys().next().value!,
      loop: number[][] = []
    let prev = '',
      cur = start
    do {
      loop.push(cur.split(',').map(Number))
      const ns = adj.get(cur)!
      assert.equal(ns.length, 2)
      const next = ns.find((n) => n !== prev)!
      adj.delete(cur)
      prev = cur
      cur = next
    } while (cur !== start)
    const corners = loop.filter(([x, y], i) => {
      const [a, b] = loop[(i + loop.length - 1) % loop.length],
        [c, d] = loop[(i + 1) % loop.length]
      return Math.abs((x - a) * (d - y) - (y - b) * (c - x)) > 1e-7
    })
    loops.push(corners.sort((a, b) => a[0] - b[0] || a[1] - b[1]))
  }
  return loops.sort((a, b) => b.length - a.length || a[0][0] - b[0][0])
}

for (const sockets of [false,true]) test('cross matches straight mating contour on all edges, sockets='+sockets, () => {
  const straight=buildTile(api,{...initialTile,sockets,props:[]})
  const gold=faceLoops(binaryStl(straight),60)
  assert.equal(gold.length,sockets?3:1)
  for (let q=0;q<4;q++){
    const stl=binaryStl(fourWayCross(api,sockets,q))
    verifyStl(stl)
    for (const axis of [0,1]) for(const face of [-60,60])
      assert.deepEqual(faceLoops(stl,face,axis),gold)
    if(sockets&&q===0) assert.deepEqual(Buffer.from(stl),readFileSync(new URL('../examples/tile-shapes/four-way-cross.stl',import.meta.url)))
  }
})

test('production Cross exports the same four mating faces as the plain prototype with decorated surfaces', () => {
  for (let turn = 0; turn < 4; turn++) {
    const tile = {...initialTile,shape:'Four-Way Cross' as const, turn, props:[],
      sockets:turn % 2 === 0, nozzle:turn % 2 === 0 ? '0.2mm' as const : '0.4mm' as const, step:true}
    const expected = faceLoops(binaryStl(fourWayCross(api,tile.sockets)),60)
    const bytes = binaryStl(buildTile(api,tile))
    verifyStl(bytes)
    for (const axis of [0,1]) for (const face of [-60,60]) assert.deepEqual(faceLoops(bytes,face,axis),expected)
  }
})

test('Cross keeps existing shape outputs byte-identical to production baseline', async () => {
  const {createHash} = await import('node:crypto')
  // Updated after PR #22 (b8995a1 / a08c016) beveled the wall cutter at the exposed trench floor,
  // preserving exact mating faces and volume while changing internal triangulation on walled shapes.
  const gold = {
    'Straight': 'e9d046ef6e445e5ce85a49a771293d9a9aaf81a0c0743669ec1ea14544c5d36a',
    '90° Corner': '9e87a3f957cc1ccd580706daf16969f91f0a2336a9075578d3c0bc102818babd',
    'T-Junction': '0f94b5a6bbd8702802909b0a978f293f4f8f26fc1f154bc7e6afe422b382df8e',
    'No Man’s Land': '55e613dcae5c9f66c2a5d0b11680d72a3d52588cfadd8aab4b073768f13e8d99',
  }
  for (const shape of Object.keys(gold) as (keyof typeof gold)[]) {
    const stl = binaryStl(buildTile(api, {...initialTile, shape, props: []}))
    verifyStl(stl)
    assert.equal(createHash('sha256').update(Buffer.from(stl)).digest('hex'), gold[shape])
  }
})
