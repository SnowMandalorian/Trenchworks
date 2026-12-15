import assert from 'node:assert/strict'
import test from 'node:test'
import {verifyAuthoredPlan,type AuthoredPlan,type InspectedPart} from '../advancedResinPlan'
const id=(k:string)=>k.repeat(64)
const parts:InspectedPart[]=[
 {id:id('a'),bounds:[[-4,-4,5],[4,4,17]]},{id:id('b'),bounds:[[-2,-2,.5],[4,4,14]]},
 {id:id('c'),bounds:[[0,0,.5],[2,2,2]]},{id:id('d'),bounds:[[0,0,0],[4,4,.19]]},{id:id('e'),bounds:[[.5,0,.5],[3,3,2]]}
]
const verified:AuthoredPlan={sourceSHA256:id('f'),roles:{miniature:[id('a')],supports:[id('b'),id('c'),id('e')],protected:[id('d')]},edits:[{kind:'wrap',parts:[id('c'),id('e')]}]}
test('explicit lower wrap accepted and application receives clearance limit',()=>assert.deepEqual(verifyAuthoredPlan(parts,id('f'),verified),{sculptKeepoutZ:4.5}))
test('stale input, protected objects and wraps near artwork refused',()=>{
 assert.throws(()=>verifyAuthoredPlan(parts,id('e'),verified),/exact original/)
 for(const [ids,reason] of [[[id('c'),id('d')],/editable supports/],[[id('c'),id('b')],/wrap selection below/]] as const)
  assert.throws(()=>verifyAuthoredPlan(parts,id('f'),{...verified,edits:[{kind:'wrap',parts:ids}]}),reason)
})
test('a qualified brace still requires worker post-geometry inspection',()=>{
 assert.doesNotThrow(()=>verifyAuthoredPlan(parts,id('f'),{...verified,edits:[{kind:'brace',parts:[id('b'),id('c')]}]}))
 assert.throws(()=>verifyAuthoredPlan(parts,id('f'),{...verified,edits:[...verified.edits,{kind:'brace',parts:[id('c'),id('b')]}]}),/distinct editable/)
})
