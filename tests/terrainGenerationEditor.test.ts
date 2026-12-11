import test from 'node:test'
import assert from 'node:assert/strict'
import {initialTile} from '../src/geometry/profile'
import {valid} from '../src/editor/placement'
import {sceneryPatch} from '../src/app/TerrainGenerator'
const recipe={preset:'grimdark-industrial' as const,seed:55,wear:.48,density:1}
test('only aesthetic fields change; constrained placements still legal and repeatable',()=>{
  for(const height of [28,36]) for(const boards of [false,true]) for(const step of [false,true]){
    const t={...initialTile,turn:1,height,boards,step,sockets:false}
    const patch=sceneryPatch(t,recipe)!
    assert.deepEqual(Object.keys(patch).sort(),['props','seed','theme','wear'])
    const next={...t,...patch};assert.ok(next.props.length>0 && next.props.every(p=>valid(next,p.kind,p,p.id)))
    assert.ok(!boards || next.props.every(p=>p.kind!=='boards'))
    assert.deepEqual(sceneryPatch(next,recipe),patch)
  }
  assert.equal(sceneryPatch({...initialTile,shape:'90° Corner'},recipe),null)
  assert.equal(sceneryPatch(initialTile,{...recipe,density:0})?.props?.length,0)
})
