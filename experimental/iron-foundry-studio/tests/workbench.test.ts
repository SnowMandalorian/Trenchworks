import test from 'node:test'
import assert from 'node:assert/strict'
import { Box3, Vector3 } from 'three'
import { benchSize, surfaceLayers } from '../workbench'

test('whole boards, fixed origin, grow only for outlying pieces and never mutate geometry bounds', () => {
  const empty = benchSize(new Box3())
  const small = new Box3(new Vector3(-200, -180, -600), new Vector3(160, 185, 750))
  assert.deepEqual(benchSize(small), empty)
  assert.deepEqual(empty, { width: 1440, depth: 792 })
  for (const sign of [1, -1]) {
    const box = small.clone().expandByPoint(new Vector3(1270 * sign, 640 * sign, -300))
    const original = box.clone()
    const { width, depth } = benchSize(box)
    assert.deepEqual(box, original)
    assert.ok(width / 2 >= 1370 && depth / 2 >= 740)
    assert.equal(width % 144, 0)
    assert.equal(depth % 144, 72)
    box.translate(new Vector3(sign, sign, 0))
    assert.deepEqual(benchSize(box), { width, depth })
  }
})

test('all three display modes clear the underside and grazing views, including elevated orbit pivots', () => {
  assert.deepEqual(surfaceLayers('wood', 100, 20), { wood: true, grid: false, shadow: true })
  assert.deepEqual(surfaceLayers('wood-grid', 100, 20), { wood: true, grid: true, shadow: true })
  assert.deepEqual(surfaceLayers('grid', 100, 20), { wood: false, grid: true, shadow: true })
  for (const mode of ['wood', 'wood-grid', 'grid'] as const) {
    for (const [eye, pivot] of [[-10, 0], [0, 0], [-1, -3], [35, 35], [20, 35]]) {
      assert.deepEqual(surfaceLayers(mode, eye, pivot), { wood: false, grid: false, shadow: false })
    }
  }
})
