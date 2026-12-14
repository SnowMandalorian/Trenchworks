'use strict'
// Main process only. Never import from a preload. The solver is still
// responsible for geometry/audit; this layer enforces the bytes and authority.
const {createHash} = require('node:crypto')
const sha = x => typeof x === 'string' && /^[0-9a-f]{64}$/.test(x)
function need(ok) { if (!ok) throw Error('Join result refused or no longer current.') }
function sceneDigest(scene) {
  need(scene && Number.isSafeInteger(scene.revision) && scene.revision >= 0 &&
    Array.isArray(scene.parts) && scene.parts.length === 2 &&
    scene.parts[0]?.id !== scene.parts[1]?.id)
  const parts = Array.from(scene.parts, p => {
    need(p && typeof p.id === 'string' && p.id.length > 0 && p.id.length <= 256 && sha(p.sha256) &&
      Array.isArray(p.position) && p.position.length === 3 && Array.from(p.position).every(Number.isFinite) &&
      Number.isFinite(p.rotation) && Number.isFinite(p.scale) && p.scale > 0 && typeof p.mirror === 'boolean')
    return [p.id, p.sha256, ...p.position, p.rotation, p.scale, p.mirror]
  })
  return createHash('sha256').update(JSON.stringify(['union',scene.revision,parts])).digest('hex')
}

// Verify exactly one open STL descriptor. Use one reusable 1 MiB buffer;
// no result chunks, streams, filenames or handles need to cross IPC.
async function auditOpen(file, approved, check, chunkBytes = 1024 ** 2) {
  const {bytes,faces,sha256,printQualified,kind}=approved
  need(kind==='research-working-copy' && printQualified===false && sha(sha256) &&
       Number.isSafeInteger(faces) && faces>0 && faces<=9_000_000 && bytes===84+50*faces)
  need(Number.isSafeInteger(chunkBytes) && chunkBytes>=84 && chunkBytes<=1024**2)
  const stable = async () => {
    const st=await file.stat()
    need(st.isFile() && st.nlink===1 && st.size===bytes)
    check()
  }
  await stable()
  const buf=Buffer.alloc(Math.min(bytes,chunkBytes))
  const hash=createHash('sha256')
  for (let at=0;at<bytes;at+=buf.length) {
    check()
    const n=Math.min(bytes-at,buf.length)
    const {bytesRead}=await file.read(buf,0,n,at)
    check()
    need(bytesRead===n && (at!==0 || buf.readUInt32LE(80)===faces))
    hash.update(buf.subarray(0,n))
  }
  await stable()
  need(hash.digest('hex')===sha256)
  return Object.freeze({kind,bytes,faces,sha256,printQualified:false})
}

// Construct before upload, never at save time. The trusted caller owns the
// revision and frame; it must invalidate on *every* selection or scene change.
function bindJob({jobId, readScene, isFrameCurrent}) {
  need(typeof jobId==='string' && /^[a-f0-9]{32}$/.test(jobId))
  const origin=readScene(), binding=sceneDigest(origin)
  const sourceSha256=Object.freeze(origin.parts.map(p=>p.sha256))
  let phase='upload', receipt
  function check() {
    need(phase!=='closed' && isFrameCurrent()===true && sceneDigest(readScene())===binding)
  }
  check()
  return Object.freeze({
    jobId, binding, sourceSha256, check,
    revoke() { phase='closed' },
    async hold(file,approved,chunkBytes) {
      check()
      need(phase==='upload')
      phase='verifying'
      try {
        receipt=await auditOpen(file,approved,check,chunkBytes)
        check()
        phase='ready'
        return receipt
      } catch (err) { phase='closed'; throw err }
    },
    async consume(commit) {
      check()
      need(phase==='ready')
      phase='saving'
      try {
        return await commit(receipt,check)
      } finally {phase='closed'}
    },
  })
}
module.exports = {bindJob, auditOpen}
