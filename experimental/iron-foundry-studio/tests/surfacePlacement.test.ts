import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { positionOnSurface, supportHit } from '../surfacePlacement'

const plate = (x: number, y: number, z: number) => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(20, 12, 4), new THREE.MeshBasicMaterial())
  mesh.position.set(x, y, z)
  return mesh
}
const ray = (x: number, y: number) => new THREE.Raycaster(new THREE.Vector3(x,y,100), new THREE.Vector3(0,0,-1))
test('a piece rests on the visible top, not in the base', () => {
  const base = plate(10, 6, 2)
  const hit = supportHit(ray(10, 6), [base])
  assert.equal(hit?.point.z, 4)
  assert.deepEqual(positionOnSurface(10, 6, hit!.point.z, {min: [2, 1, -3], max:[8, 5, 5]}), [5, 3, 7])
  assert.equal(base.position.z, 2)
})
test('highest actual surface wins; exclude moving piece, do not treat bounds as a surface', () => {
  const base = plate(0, 0, 2), moving = plate(0, 0, 20), rotated = plate(40, 0, 8)
  rotated.rotation.z = Math.PI/4
  rotated.scale.x = -1
  assert.equal(supportHit(ray(0,0), [base,moving])?.point.z, 22)
  assert.equal(supportHit(ray(0,0), [base,moving], moving)?.point.z, 4)
  assert.equal(supportHit(ray(40,0), [rotated])?.point.z, 10)
  assert.equal(supportHit(ray(49,9), [rotated]), undefined)
})
test('a vertical face is not a support', () => {
  const slab = plate(0,0,5)
  const side = new THREE.Raycaster(new THREE.Vector3(100, 0, 5),new THREE.Vector3(-1,0,0))
  assert.equal(supportHit(side, [slab]), undefined)
})
