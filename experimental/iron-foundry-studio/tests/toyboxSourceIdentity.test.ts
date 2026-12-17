import test from 'node:test'
import assert from 'node:assert/strict'
import {sourceIdentity,mergeVerifiedSources} from '../toyboxSourceIdentity'

test('same bytes retain two paths; changed bytes retain pinned prior hash and aliases',()=>{
 const original={key:'original',version:'v1',path:'trench_corner_FINAL_v2.stl',checkedAt:1}
 const renamed={key:'copy',version:'copy1',path:'trench_corner_FINAL_v2 (1).stl',checkedAt:2}
 const old={hash:'a',toybox:{verifiedSources:mergeVerifiedSources([original],[renamed])}}
 assert.equal(sourceIdentity([old]).changed(old),false)
 assert.equal(old.toybox.verifiedSources.length,2)
 const updated={hash:'b',toybox:{verifiedSources:[{...original,version:'v2',checkedAt:3}]}}
 const restored=sourceIdentity(JSON.parse(JSON.stringify([old,updated])))
 assert.equal(restored.changed(old),true)
 assert.equal(restored.changed(updated),false)
 assert.equal(restored.latest.get('copy')?.hash,'a')
 assert.equal(restored.latest.get('original')?.hash,'b')
 assert.equal(old.toybox.verifiedSources[0].version,'v1')
})
