import test from 'node:test'
import assert from 'node:assert/strict'
import { seatingFor, sizeHint, baseHint } from '../ferrari-ux-seating'
import { rigid } from '../assembly'
import type { Piece } from '../terrain'

type V = Piece['position']
const source = (min: V = [0, 0, -3], max: V = [12, 10, 7]) =>
  new Map([['a', { bounds: { min, max } }]])
const piece = (z: number, extras: Partial<Piece> = {}): Piece =>
  ({ id: 'p', hash: 'a', rotation: 0, mirror: false, scale: 1, position: [0, 0, z], ...extras })

test('source bottom, not local origin: scaled, turned and mirrored', () => {
  const p = piece(18, { scale: 2, mirror: true, rotation: 90 })
  const check = seatingFor(p, [p], source())!
  assert.equal(check.action, 'drop')
  assert.deepEqual(check.target, [0, 0, 6])
  assert.equal(baseHint(check), 'Base 12 mm above table')
  assert.match(sizeHint(check), /20 × 24 × 20 mm/)
  assert.equal(p.position[2], 18)
})

test('lifting a buried part and respecting the export contact tolerance', () => {
  const p = piece(-4)
  assert.equal(seatingFor(p, [p], source())?.action, 'lift')
  assert.deepEqual(seatingFor(p, [p], source())?.target, [0, 0, 3])
  const near = piece(3.0009)
  assert.equal(seatingFor(near, [near], source())?.action, 'resting')
  assert.equal(seatingFor(near, [near], source())?.target, undefined)
})

test('avoid dropping onto or through another part even when destination is clear', () => {
  const p = piece(50)
  for (const z of [3, 22, 40]) {
    const check = seatingFor(p, [p, piece(z, {id:'q'})], source())!
    assert.equal(check.action, 'obstructed')
    assert.equal(check.target, undefined)
  }
})

test('touching edges are not an obstruction; rotation and mirroring matter', () => {
  const p = piece(40)
  const q = piece(3, {id:'q', position:[12,0,3]})
  assert.equal(seatingFor(p, [p, q], source())?.action, 'drop')
  assert.equal(seatingFor(p, [p, {...q, mirror:true}], source())?.action, 'obstructed')
  assert.equal(seatingFor(p, [p, {...q, rotation:90}], source())?.action, 'obstructed')
})

test('whole grouped assembly rests on lowest member, preserving vertical spacing', () => {
  const p = piece(20, {group:'g'})
  const q = piece(7, {id:'q', group:'g', position:[20,0,7]})
  const check = seatingFor(p, [p, q], source())!
  assert.deepEqual(check.target, [0, 0, 16])
  assert.deepEqual(check.size, [32, 10, 23])
  assert.equal(baseHint(check), 'Group base 4 mm above table')
  const moved = rigid([p,q], p, { ...p, position:check.target! })
  assert.deepEqual(moved[1].position, [20, 0, 3])
  assert.equal(seatingFor(moved[0], moved, source())?.action, 'resting')
  const block = piece(3, {id:'b', position:[20,0,3]})
  assert.equal(seatingFor(p, [p, q, block], source())?.action, 'obstructed')
})

test('source unavailable or unsafe: no action, no fabricated placement', () => {
  const p = piece(40)
  assert.equal(seatingFor(p, [p], new Map()), undefined)
  assert.equal(seatingFor(p, [p], source([0,0,NaN])), undefined)
  assert.equal(seatingFor(p, [p,piece(0,{id:'q',hash:'lost'})], source())?.action, 'obstructed')
})

test('A1 dimensions: exact limit, oversize axis, and rotated conservative box', () => {
  const hint = (max:V, rotation=0) => {
    const p = piece(0,{rotation})
    return sizeHint(seatingFor(p,[p],source([0,0,0],max))!)
  }
  assert.match(hint([10,10,10]), /Within A1 dimensions/)
  assert.match(hint([256,256,256],90), /At A1 limit/)
  assert.match(hint([256.001,10,10]), />256 .*X over 256/)
  assert.match(hint([299,120,30],90), /Y over 256/)
  assert.match(hint([215,215,30],45), /May exceed A1/)
  assert.match(hint([20,20,260],45), /Z over 256/)
})
