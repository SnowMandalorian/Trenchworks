// Read-only digital print gate. Test in-memory re-grounding separately, never write a modified STL.
import { verifyStl } from '../../../src/geometry/binaryStl'
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'

function check(buffer:ArrayBuffer){
  try { return { accepted: true, facets:verifyStl(buffer) } }
  catch(error){ return {accepted:false, reason:String(error)} }
}
assert(process.argv.length > 2)
for (const name of process.argv.slice(2)){
  const data = readFileSync(name)
  const ab = Uint8Array.from(data).buffer
  const raw = check(ab)
  const sha256 = createHash('sha256').update(data).digest('hex')
  const view = new DataView(ab)
  assert.equal(view.getUint32(80,true)*50+84, ab.byteLength)
  let min = Infinity
  for(let p=104;p<ab.byteLength;p+=50)
    for(let j=0;j<36;j+=12) min=Math.min(min,view.getFloat32(p+j,true))
  for(let p=104;p<ab.byteLength;p+=50)
    for(let j=0;j<36;j+=12) view.setFloat32(p+j,view.getFloat32(p+j,true)-min,true)
  const grounded = check(ab)
  if(name.endsWith('.strict.stl')){
    assert(raw.accepted && grounded.accepted && min===0)
    const hole = ab.slice(0,-50)
    new DataView(hole).setUint32(80,view.getUint32(80,true)-1,true)
    assert.throws(()=>verifyStl(hole), /open edge/)
  }
  console.log(JSON.stringify({name:basename(name),sha256,raw,minZ:min,grounded}))
}
