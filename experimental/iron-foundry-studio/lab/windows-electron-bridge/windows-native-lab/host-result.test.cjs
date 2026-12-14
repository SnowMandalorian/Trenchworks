'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {createHash}=require('node:crypto')
const {bindJob}=require('./host-result.cjs')
function setup(faces=45_000) {
  const h=Buffer.alloc(84+50*faces);h.writeUInt32LE(faces,80)
  const out={kind:'research-working-copy',bytes:h.length,faces,printQualified:false,
    sha256:createHash('sha256').update(h).digest('hex'),secret:'host only'}
  const scene={revision:4,parts:['a','b'].map(id=>({id,sha256:id.repeat(64),position:[0,0,0],scale:1,rotation:0,mirror:false}))}
  const frame={live:true}
  const gate=bindJob({jobId:'e'.repeat(32),readScene:()=>scene,isFrameCurrent:()=>frame.live})
  const buffers=new Set()
  const file={stat:async()=>({isFile:()=>true,nlink:1,size:h.length}),read:async(b,o,n,pos)=>{
    assert(n<=1048576);buffers.add(b);return {bytesRead:h.copy(b,o,pos,pos+n)}
  }}
  return {gate,scene,frame,out,file,buffers,h}
}
test('multi-chunk audit holds metadata only; exact result bound to single save',async()=>{
  const {gate,file,out,buffers}=setup()
  const got=await gate.hold(file,out)
  assert.equal(buffers.size,1)
  assert.deepEqual(Object.keys(got),['kind','bytes','faces','sha256','printQualified'])
  assert(Object.isFrozen(got))
  assert.equal(await gate.consume((m,live)=>{live();return m.sha256}),out.sha256)
  await assert.rejects(gate.consume(()=>assert.fail('second save')))
})
for(const [name,change] of Object.entries({
  revision:x=>x.scene.revision++, rotation:x=>x.scene.parts[0].rotation=15, hash:x=>x.scene.parts[0].sha256='e'.repeat(64),
  swapped:x=>x.scene.parts.reverse(), mirror:x=>x.scene.parts[1].mirror=true, position:x=>x.scene.parts[0].position[2]=2,
  scale:x=>x.scene.parts[0].scale=2, frame:x=>x.frame.live=false, selection:x=>x.scene.parts[1].id='different',
  cancel:x=>x.gate.revoke()
}))test('reject stale '+name+' during save',async()=>{
  const x=setup(123)
  await x.gate.hold(x.file,x.out)
  await assert.rejects(x.gate.consume(async(_,live)=>{change(x);live()}),/refused/)
})
test('abort during async read cannot revive a job',async()=>{
  const x=setup(),r=x.file.read
  x.file.read=async(...args)=>{x.gate.revoke();return r(...args)}
  await assert.rejects(x.gate.hold(x.file,x.out),/refused/)
  await assert.rejects(x.gate.consume(()=>assert.fail()))
})
for(const [name,change] of Object.entries({
  short:x=>x.file.read=async()=>({bytesRead:1}),wrongHeader:x=>x.h.writeUInt32LE(72,80),
  checksum:x=>x.h[92]=45, printable:x=>x.out.printQualified=true, bytes:x=>x.out.bytes--,
}))test('reject '+name,async()=>{
  const x=setup(123);change(x);await assert.rejects(x.gate.hold(x.file,x.out),/refused/)
  await assert.rejects(x.gate.hold(x.file,x.out),/refused/)
})
test('8,478,036-record synthetic transport extent without a full-file allocation',async()=>{
  // Byte transport stress only: zero records are NOT valid mesh geometry.
  const {gate}=setup(1)
  const faces=8_478_036, size=84+50*faces
  const hash=createHash('sha256')
  const header=Buffer.alloc(84)
  header.writeUInt32LE(faces,80)
  hash.update(header)
  const zeros=Buffer.alloc(65536)
  for(let i=84;i<size;i+=zeros.length)hash.update(zeros.subarray(0,Math.min(size-i,zeros.length)))
  const expected=hash.digest('hex')
  let calls=0,buffer
  const f={stat:async()=>({isFile:()=>true,nlink:1,size}),read:async(b,o,n,pos)=>{
    if(buffer)assert.equal(b,buffer)
    buffer=b;calls++;b.fill(0);if(pos===0)header.copy(b);return {bytesRead:n}
  }}
  const result=await gate.hold(f,{faces,sha256:expected,bytes:size,kind:'research-working-copy',printQualified:false})
  assert.equal(result.sha256,expected)
  assert.equal(buffer.length,1048576)
  assert.equal(calls,405)
  assert(JSON.stringify(result).length<256)
})
