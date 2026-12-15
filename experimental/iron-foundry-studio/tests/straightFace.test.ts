import test from 'node:test'
import assert from 'node:assert/strict'
import { supportingContact, supportingFaces } from '../straightFace'
type V=[number,number,number]
const left=[0,0,0, 0,0,10, 0,10,0]
const right=[10,0,0, 10,10,0, 10,0,10]
function faces(rows=[left,right]){
  return supportingFaces([0,0,0],[10,10,10],fn=>rows.forEach(fn))
}
const piece=(position:V=[0,0,0],rotation=0,mirror=false)=>({position,rotation,mirror,scale:1})
test('gap snap preserves pivot, vertical coordinate and actual overlapping patches',()=>{
 const a=piece([.25,1,2]), b=piece([12.25,1,2])
 const r=supportingContact(a,faces(),b,faces(),true)
 assert.deepEqual(r,{state:'near',gap:2,snap:[2.25,1,2]})
 assert.deepEqual(supportingContact({...a,position:r!.snap!},faces(),b,faces(),false),{state:'touching',gap:0})
})
test('refuses already overlapping, skew, too distant, offset beyond actual patches',()=>{
 const a=piece()
 for(const b of [piece([9,0,0]),piece([11,0,0],1),piece([14,0,0]),piece([11,11,0]),piece([11,0,11])])
   assert.equal(supportingContact(a,faces(),b,faces(),true),undefined)
})
test('a protrusion, non-coplanar triangle or tiny isolated decorative patch cannot qualify',()=>{
 const spur=[11,0,0, 11,.5,0, 11,0,.5]
 const high:V=[11,10,10]
 const a = supportingFaces([0,0,0],high,fn=>[left,right,spur].forEach(fn))
 assert.equal(supportingContact(piece(),a,piece([12,0,0]),faces(),true),undefined)
 const b=faces([[10,0,0, 10.01,10,0, 10,0,10]])
 assert.equal(supportingContact(piece(),b,piece([12,0,0]),faces(),true),undefined)
})
test('rotated or mirrored existing pose snaps only if true supporting faces oppose',()=>{
 const a=piece([2,0,0]), b=piece([24,10,0],180)
 assert.deepEqual(supportingContact(a,faces(),b,faces(),true)?.snap,[4,0,0])
 const c=piece([24,0,0],0,true)
 assert.deepEqual(supportingContact(a,faces(),c,faces(),true)?.snap,[4,0,0])
})

test('out-of-range proposed origin refuses without throwing',()=>{
 const far=supportingFaces([30,0,0],[40,10,10],fn=>[
   [30,0,0,30,10,0,30,0,10],[40,0,0,40,10,0,40,0,10]
 ].forEach(fn))
 // Target origin lies inside limit while actual target face lies outside;
 // placing moving origin there after accounting for its own face exceeds limit.
 const a=piece([999999,0,0]), b=piece([999980.5,0,0])
 assert.equal(supportingContact(a,faces(),b,far,true),undefined)
})
