import { test } from 'node:test'
import assert from 'node:assert/strict'
import Module from 'manifold-3d'
import { buildTile } from '../src/geometry/buildTile'
import { binaryStl, verifyStl } from '../src/geometry/binaryStl'
import {
  initialTile,
  SHAPES,
  LIBRARY,
  type Kind,
  type Tile,
} from '../src/geometry/profile'
import { anchors, referenceSpot, valid } from '../src/editor/placement'
const api = await Module()
api.setup()
const make = (opts: Partial<Tile> = {}) => ({
  ...initialTile,
  props: [],
  ...opts,
})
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
function faceLoops(data: ArrayBuffer, x: number) {
  const edges = new Map<string, [string, string]>()
  for (const tri of facets(data).filter((t) => t.every((p) => p[0] === x))) {
    const ids = tri.map((p) =>
      p
        .slice(1)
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
test('exported Straight with boards matches rotated Corner without boards on its west face', () => {
  const straight = binaryStl(buildTile(api, make({ props: initialTile.props })))
  const corner = binaryStl(
    buildTile(api, make({ shape: '90° Corner', turn: 1, boards: false })),
  )
  const a = faceLoops(straight, 60),
    b = faceLoops(corner, -60)
  assert.deepEqual(a, b)
  assert.equal(a.length, 3)
  const outer = a.find((l) => l.some(([u]) => u === -60))!
  for (const point of [
    [-29, 4],
    [29, 4],
    [-29, 40],
    [29, 40],
  ])
    assert(outer.some((p) => p.toString() === point.toString()))
  for (const offset of [-45, 45]) {
    const socket = a.find((loop) =>
      loop.every(([u]) => Math.abs(u - offset) < 4),
    )!
    assert(socket)
    assert(
      Math.abs(Math.min(...socket.map((p) => p[0])) - (offset - 3.15)) < 0.001,
    )
    assert(
      socket.some(
        ([u, z]) => Math.abs(u - offset) < 0.001 && Math.abs(z - 8.85) < 0.001,
      ),
    )
  }
  assert(
    facets(straight).some((t) =>
      t.every((p) => Math.abs(p[0] - 57.7) < 0.0001),
    ),
  )
})
test('all tile types and quarter-turns export a print-safe connected STL', () => {
  for (const shape of SHAPES)
    for (let turn = 0; turn < 4; turn++) {
      const t = make({
        shape,
        turn,
        step: turn % 2 === 0,
        boards: turn !== 1,
        sockets: turn !== 2,
      })
      assert(verifyStl(binaryStl(buildTile(api, t))) > 10)
    }
})
test('size, width and height limits, props, rotations and embedding', () => {
  for (const [size, width, height] of [
    [110, 48, 24],
    [160, 70, 48],
    [120, 58, 36],
  ])
    for (const kind of Object.keys(LIBRARY) as Kind[]) {
      const t = make({ size, width, height, step: true })
      for (const q of LIBRARY[kind].allowRotate90 ? [0, 1] : [0]) {
        const p = anchors(t, kind, q)[0]
        if (!p) continue
        assert(valid(t, kind, p))
        const prop = { ...p, kind, id: 'test' }
        assert(!valid({ ...t, props: [prop] }, kind, p))
        assert.doesNotThrow(
          () => binaryStl(buildTile(api, { ...t, props: [prop] })),
          kind,
        )
      }
    }
})
test('default firing step leaves 33 mm and room for the 32 mm base', () => {
  const t = make({ step: true })
  assert.equal(t.width - 25, 33)
  const p = referenceSpot(t)!
  assert(p)
  assert(p.y - 16 >= -29 + 25)
})
