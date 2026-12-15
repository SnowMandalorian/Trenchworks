import test from 'node:test'
import assert from 'node:assert/strict'
import {audit, auditPlacementSurfaces} from '../geometryTopology'
const vertices=[0,0,0, 1,0,0, 0,1,0, 0,0,1]
const facets=[0,2,1, 0,1,3, 2,0,3, 1,2,3]
const positions=new Float32Array([...vertices,...vertices.map((v,i)=>i%3===0?v+2:v)])
const indices=new Uint32Array([...facets,...facets.map(i=>i+4)])
test('two independent closed shells qualify as placement surfaces only',()=>{
 const mesh={groups:[],positions,indices}
 assert.doesNotThrow(()=>auditPlacementSurfaces(mesh))
 assert.throws(()=>audit(mesh),/one connected shell/)
})
test('missing facet, inconsistent winding and zero-area triangles all refuse placement audit',()=>{
 assert.throws(()=>auditPlacementSurfaces({groups:[],positions,indices:indices.slice(0,-3)}),/Open edge/)
 const reversed=indices.slice();[reversed[1],reversed[2]]=[reversed[2],reversed[1]]
 assert.throws(()=>auditPlacementSurfaces({groups:[],positions,indices:reversed}),/inconsistent winding/)
 const flat=positions.slice();flat[7]=0
 assert.throws(()=>auditPlacementSurfaces({groups:[],positions:flat,indices}),/Zero-area/)
})
