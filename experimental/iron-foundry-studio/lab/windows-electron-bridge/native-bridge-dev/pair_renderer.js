// Dev fixture only. Stream sources via the isolated scheme then through the
// same bounded preload as the small harness; don't retain the complete buffers.
window.runApprovedPair = async () => {
  const lab = window.ifsJoinLab
  if (location.origin !== 'ifspair://benchmark' || typeof window.require !== 'undefined')
    throw Error('Untrusted fixture renderer.')
  const clock = performance.now.bind(performance)
  const setup = clock()
  const {slots,chunkBytes} = await lab.start()
  let uploadChunks = 0
  for (const {slot,bytes:size} of slots) {
    const response = await fetch('/part-' + slot,{cache:'no-store',credentials:'omit'})
    if (!response.ok || !response.body) throw Error('Approved input unavailable.')
    const reader = response.body.getReader()
    let fill = 0
    let offset = 0
    let chunk = new Uint8Array(chunkBytes)
    try {
      const send = async () => {
        const buffer = fill === chunk.length ? chunk.buffer : chunk.buffer.slice(0,fill)
        if (await lab.append(slot,offset,buffer) !== offset+fill) throw Error('Invalid upload acknowledgement.')
        uploadChunks++
        offset += fill
        fill = 0
        chunk = new Uint8Array(chunkBytes)
      }
      for (;;) {
        const {done,value} = await reader.read()
        if (done) break
        for (let pos=0; pos<value.length;) {
          const n = Math.min(value.length-pos,chunk.length-fill)
          chunk.set(value.subarray(pos,pos+n),fill)
          pos += n
          fill += n
          if (fill === chunk.length) await send()
        }
      }
      if (fill) await send()
      if (offset !== size) throw Error('Unexpected source stream size.')
    } finally { await reader.cancel() }
  }
  const uploaded = clock()
  const result = await lab.execute()
  if (result.kind !== 'research-working-copy' || result.printQualified !== false)
    throw Error('Unexpected result classification.')
  const solved = clock()
  const proof = new Uint8Array(Math.ceil(result.bytes/chunkBytes)*32)
  let downloaded = 0
  let downloadChunks = 0
  for (;;) {
    const {offset,bytes,done} = await lab.next()
    if (offset !== downloaded || offset+bytes.byteLength > result.bytes || bytes.byteLength > chunkBytes)
      throw Error('Unexpected output chunk.')
    proof.set(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),32*downloadChunks)
    downloaded += bytes.byteLength
    downloadChunks++
    if (done) break
  }
  const hex = b => Array.from(new Uint8Array(b),n => n.toString(16).padStart(2,'0')).join('')
  if (downloaded !== result.bytes || hex(await crypto.subtle.digest('SHA-256',proof)) !== result.streamedProof)
    throw Error('Transmitted bytes did not match main-process proof.')
  return {result, uploadChunks, downloadChunks, outputBytes:downloaded,
    uploadMs:Math.round(uploaded-setup), processingAndVerificationMs:Math.round(solved-uploaded),
    outputTransferAndVerificationMs:Math.round(clock()-solved)}
}
