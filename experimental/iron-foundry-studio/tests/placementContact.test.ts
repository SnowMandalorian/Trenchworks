import test from 'node:test'
import assert from 'node:assert/strict'
import {placementContact} from '../placementContact'

type XYZ=[number,number,number]
const piece=(id:string,x:number,y=0,z=0)=>({id,hash:'wall',position:[x,y,z] as XYZ,scale:1,mirror:false,rotation:0})
function prism(xy:number[][],cap:number[][]){
  const n=xy.length
  const vertices=[...xy.map(p=>[...p,0]),...xy.map(p=>[...p,5])]
  const faces=cap.flatMap(([a,b,c])=>[[a,c,b],[a+n,b+n,c+n]])
  for(let i=0;i<n;i++){
    const j=(i+1)%n
    faces.push([i,j,j+n],[i,j+n,i+n])
  }
  return {name:'Wall',triangles:faces.length,positions:Float32Array.from(faces.flatMap(f=>f.flatMap(i=>vertices[i]))),
    bounds:{min:[0,0,0] as XYZ,max:[Math.max(...xy.map(p=>p[0])),Math.max(...xy.map(p=>p[1])),5] as XYZ}}
}
const wall=prism([[0,0],[10,0],[10,4],[0,4]],[[0,1,2],[0,2,3]])
const q=piece('fixed',0)
function check(x:number,y=0,z=0){return placementContact(piece('moving',x,y,z),wall,q,wall)}
test('separate, near, flush, shallow and deep overlap are distinct; snap is a proposal',()=>{
  assert.deepEqual(check(14),{state:'apart',gap:4})
  assert.deepEqual(check(11),{state:'near',gap:1,snap:[10,0,0]})
  assert.deepEqual(check(10),{state:'touching',gap:0})
  assert.deepEqual(check(9),{state:'overlapping',snap:[10,0,0]})
  assert.deepEqual(check(0),{state:'overlapping'})
  assert.deepEqual(check(-11),{state:'near',gap:1,snap:[-10,0,0]})
  assert.deepEqual(q,piece('fixed',0))
})
test('corners, floor contact and stacking; no upward ceiling snap',()=>{
  assert.deepEqual(check(11,5),{state:'near',gap:Math.SQRT2,snap:[10,4,0]})
  assert.equal(check(10,4).state,'touching')
  assert.deepEqual(check(0,0,6),{state:'near',gap:1,snap:[0,0,5]})
  assert.equal(check(0,0,5).state,'touching')
  assert.equal(check(0,0,4).state,'overlapping')
  assert.equal(placementContact(q,wall,piece('top',0,0,6),wall).snap,undefined)
})
test('true projected faces, not overlapping bounds, identify a concave empty pocket',()=>{
  const elbow=prism([[0,0],[10,0],[10,2],[2,2],[2,10],[0,10]],[[0,1,2],[0,2,3],[0,3,4],[0,4,5]])
  const t=placementContact(piece('moving',3,4),wall,q,elbow)
  assert.deepEqual(t,{state:'near',gap:1,snap:[2,4,0]})
  assert.equal(placementContact(piece('moving',2,4),wall,q,elbow).state,'touching')
  assert.equal(placementContact(piece('moving',1,4),wall,q,elbow).state,'overlapping')
})
test('yaw, mirror, scale and off-origin extents use table transforms',()=>{
  const rotated={...piece('a',13),rotation:90,scale:.5}
  assert.equal(placementContact(rotated,wall,q,wall).gap,1)
  const mirrored={...piece('b',21),mirror:true}
  assert.deepEqual(placementContact(mirrored,wall,q,wall).snap,[20,0,0])
  const odd={...piece('odd',12),rotation:43}
  const proposal=placementContact(odd,wall,q,wall)
  assert.ok(proposal.snap)
  assert.equal(placementContact({...odd,position:proposal.snap},wall,q,wall).state,'touching')
})
test('sampled, malformed, non-prismatic or open surfaces are not solid claims',()=>{
  const p=piece('moving',0)
  const tapered={...wall,positions:wall.positions.slice()};tapered.positions[1]=1
  const bad={...wall,positions:wall.positions.slice()};bad.positions[1]=NaN
  const open={...wall,positions:wall.positions.slice(9),triangles:11}
  for(const asset of [bad,open,tapered,{...wall,triangles:1000000}]){
    assert.deepEqual(placementContact(p,asset,q,wall),{state:'unknown'})
  }
  assert.equal(placementContact(q,wall,q,wall).state,'unknown')
  assert.equal(placementContact(piece('bad',Infinity),wall,q,wall).state,'unknown')
})
