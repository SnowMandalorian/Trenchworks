import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, writeFile, readdir, access } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { run } from './section.mts'
import { encodeMesh,verifyStl } from '../../../src/geometry/binaryStl'
const dir=await mkdtemp(join(tmpdir(),'colossus-section-test-')), source=join(dir,'input.stl')
const upper=[[0,0],[490,0],[490,82],[160,82],[160,108],[0,108]]
// Realistic test-scale extent, intentionally plain irregular exhibition plinth with asymmetric ends.
// Triangulate an L-shaped polygon by hand for a bounded independent control.
const cap=[0,1,3,1,2,3,0,3,5,3,4,5],v=[...upper.map(p=>[...p,0]),...upper.map(p=>[...p,12])].flat(),ids=[]
for(let i=0;i<cap.length;i+=3){const [a,b,c]=cap.slice(i,i+3);ids.push(c,b,a,a+6,b+6,c+6)}
for(let i=0;i<6;i++){const j=(i+1)%6;ids.push(i,j,j+6,i,j+6,i+6)}
const stl=new Uint8Array(encodeMesh({positions:new Float32Array(v),indices:new Uint32Array(ids),groups:[]}));await writeFile(source,stl)
const sha=(a:Uint8Array)=>createHash('sha256').update(a).digest('hex')
const r={format:'colossus-section/1',sourceRole:'original',sourceSha256:sha(stl),measureFaceRetention:true}
test('A1 partition, strict serialized gate, bed transform, volume conservation and seams',async()=>{
 const out=join(dir,'partition'),rep=await run(r,source,out)
 assert.equal(rep.parts.length,2);assert.deepEqual(rep.seamPlanes,[[245],[],[]]);assert.equal(rep.seams[0].gapMm,0)
 assert.deepEqual(rep.seams[0].capAreasMm2,[984,984]);assert(rep.cutVolumeResidualMm3<1e-4)
 for(const part of rep.parts){const bytes=await readFile(join(out,part.filename));assert.equal(sha(bytes),part.sha256);assert.equal(verifyStl(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)),part.facets);assert(part.strict);assert(part.plateBounds.min[2]===0);assert(part.dimensionsMm[0]<=245+1e-6);assert.equal(part.plateBounds.min[0]+part.plateToWorldMm[0],part.worldBounds.min[0])}
 assert.equal(sha(await readFile(source)),r.sourceSha256)
})
test('remove old base and add concave display foundation, then crop',async()=>{
 const recipe={...r,removeBelowZ:4,crop:{low:[-1,-1,0],high:[310,200,13]},foundation:{outline:[[-2,-2],[312,-2],[312,83],[162,83],[162,109],[-2,109]],bottomZ:1,topZ:4.6}}
 const a=await run(recipe,source,join(dir,'adapted'));assert.equal(a.adapted.bounds.min[2],1);assert.equal(a.adapted.bounds.max[0],312);assert.equal(a.parts.length,2);assert(a.parts.every(p=>p.strict))
})
test('hash and proxy guards; malformed source',async()=>{
 await assert.rejects(run({...r,sourceRole:'proxy'},source,join(dir,'bad')),/original/);await assert.rejects(run({...r,sourceSha256:'0'.repeat(64)},source,join(dir,'bad')),/SHA/)
 const f=join(dir,'truncated.stl');await writeFile(f,stl.slice(0,-1));await assert.rejects(run(r,f,join(dir,'bad')),/table/);await assert.rejects(access(join(dir,'bad')))
})
test('explicit seam planes must fit envelope, supports multiple splits and leaves originals unmodified',async()=>{
 await assert.rejects(run({...r,seams:[[200],[],[]]},source,join(dir,'bad')),/fit envelope/)
 const p=await run({...r,seams:[[150,300],[],[]]},source,join(dir,'manual'));assert.equal(p.parts.length,3);assert.equal(p.seams.length,2);assert.equal(sha(await readFile(source)),r.sourceSha256)
})
test('reject empty crop, detached adapter and self-crossing perimeter',async()=>{
 await assert.rejects(run({...r,removeBelowZ:100},source,join(dir,'bad')),/Base removal/)
 await assert.rejects(run({...r,foundation:{outline:[[0,0],[10,0],[10,10]],bottomZ:-5,topZ:-3}},source,join(dir,'bad')),/overlap/)
 await assert.rejects(run({...r,foundation:{outline:[[0,0],[10,10],[0,10],[10,0]],bottomZ:0,topZ:2}},source,join(dir,'bad')),/Self-intersecting/)
})
test('refuse overwrite and excessive partitions',async()=>{
 await assert.rejects(run(r,source,dir),/overwrite/);await assert.rejects(run({...r,maxPieces:1},source,join(dir,'bad')),/budget/)
 assert(!(await readdir(dir)).some(s=>s.startsWith('.colossus-section-')))
})
