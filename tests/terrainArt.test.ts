import assert from 'node:assert/strict'
import test from 'node:test'
import { createWeathering, type ReliefOptions } from '../src/geometry/terrainArt'
import { EDGE_KEEP_OUT_MM, FLOOR_MM, HYBRID_LOCATOR_DEPTH_MM, MIN_FEATURE_MM } from '../src/geometry/profile'
const opts:ReliefOptions = {seed:55,wear:1,nozzle:'0.4mm',halfTileMm:60,surfaceZMm:FLOOR_MM}
test('seeded relief is independent of visit order and wear zero is genuinely flat',()=>{
  const coords=Array.from({length:100},(_,i)=>[i%10*7-35,Math.floor(i/10)*7-35] as const)
  const draw=(seed:number,wear=1)=>{const f=createWeathering({...opts,seed,wear});return coords.map(([x,y])=>f(x,y))}
  const expected=draw(55), f=createWeathering(opts)
  assert.deepEqual([...coords].reverse().map(([x,y])=>f(x,y)).reverse(),expected)
  assert.notDeepEqual(expected,draw(56));assert.ok(draw(55,0).every(v=>v===0))
  assert.ok(Math.max(...expected)>.25 && Math.min(...expected)<-.25)
})
test('both nozzles preserve seams, seats and reserved floor; triangle slopes stay below 45 degrees',()=>{
 for(const nozzle of ['0.4mm','0.2mm'] as const) for(const seed of [2,55,126]) {
  const floor=MIN_FEATURE_MM+HYBRID_LOCATOR_DEPTH_MM+.2,seat={x0:-16,x1:1,y0:-6,y1:10}
  const f=createWeathering({...opts,nozzle,seed,surfaceZMm:floor,reservedLocatorMm:HYBRID_LOCATOR_DEPTH_MM,seats:[seat]})
  for(let y=-60;y<=60;y++)for(let x=-60;x<=60;x++){
    const h=f(x,y)
    if(Math.max(Math.abs(x),Math.abs(y))>=60-EDGE_KEEP_OUT_MM || (x>=-16&&x<=1&&y>=-6&&y<=10)) assert.equal(h,0)
    assert.ok(floor+h-HYBRID_LOCATOR_DEPTH_MM>=MIN_FEATURE_MM-1e-12)
    assert.ok(Math.abs(h)<=1.5)
    assert.ok(Math.hypot(f(x+1,y)-h,f(x,y+1)-h)<1)
  }
 }
})
test('invalid reserves and ambiguous seat bounds rejected before sampling',()=>{
 assert.throws(()=>createWeathering({...opts,reservedLocatorMm:3}),RangeError)
 assert.throws(()=>createWeathering({...opts,seats:[{x0:8,x1:0,y0:0,y1:9}]}),RangeError)
})
