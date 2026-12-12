import assert from 'node:assert/strict'
import {test} from 'node:test'
import {mkdtemp,readFile,writeFile,access} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {build} from './adapter.mts'
import {encodeMesh,verifyStl} from '../../../src/geometry/binaryStl'
const dir=await mkdtemp(join(tmpdir(),'adapter-tests-'))
// Taper: lower 2x4 at z0 expands to 6x8 at z4. Interpolated XY size at
// seat depth 1.6 must be 3.6x5.6; reading only low vertices gives 2x4.
const points=[[-1,-2,0],[1,-2,0],[1,2,0],[-1,2,0],[-3,-4,4],[3,-4,4],[3,4,4],[-3,4,4]]
const faces=[0,2,1,0,3,2,4,5,6,4,6,7,0,1,5,0,5,4,1,2,6,1,6,5,2,3,7,2,7,6,3,0,4,3,4,7]
const bytes=new Uint8Array(encodeMesh({positions:new Float32Array(points.flat()),indices:new Uint32Array(faces),groups:[]})),sha=createHash('sha256').update(bytes).digest('hex')
await writeFile(join(dir,'taper.stl'),bytes)
const seat={name:'independent taper',kind:'actual-binary-stl',path:'taper.stl',expectedSha256:sha,centerXY:[71,77],placementOriginXY:[71,77],zRotationDeg:90,topMm:41.6}
const recipe={format:'colossus-diorama-adapter/1',seats:[seat]}
test('piece dimensions, actual edge-band extents, seating datum, yaw, traceability and all serialized gates',async()=>{
 const path=join(dir,'out'),r=await build(recipe,dir,path),s=r.sourceMeasurements[0]
 assert.equal(s.sourceSha256,sha)
 assert.deepEqual(s.pocketSizeMm.map((n:number)=>+n.toFixed(2)),[6,4,1.6])
 assert.equal(s.socketFloorZ,40);assert.equal(r.parts.length,2);assert(r.cutVolumeResidualMm3<1e-4)
 for(const p of [...r.parts,...r.extra]){const bytes=await readFile(join(path,p.filename));assert.equal(verifyStl(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)),p.facets);assert(p.dimensionsMm.every((v:number)=>v<=245.001))}
 assert.deepEqual(r.parts.map(p=>p.dimensionsMm.slice(0,2).map(Math.round)),[[180,240],[180,240]])
})
test('bad source hash, nonfinite values, and crossing scenic seat are rejected without completed destination',async()=>{
 for(const [i,mut] of [{expectedSha256:'0'.repeat(64)},{uniformScale:-1},{placementOriginXY:[180,50]}].entries()){
  const out=join(dir,'reject-'+i);await assert.rejects(build({...recipe,seats:[{...seat,...mut}]},dir,out));await assert.rejects(access(out))
 }
})
test('a planning surrogate never acquires a fabricated source hash or a measured-fit label',async()=>{
 const p=await build({...recipe,seats:[{name:'report',kind:'report-envelope',reportedSizeXY:[30,10],centerXY:[60,30],topMm:41.6,zRotationDeg:0}]},dir,join(dir,'surrogate'))
 assert.equal(p.sourceMeasurements[0].sourceSha256,null);assert.match(p.sourceMeasurements[0].evidence,/report-only/)
})
