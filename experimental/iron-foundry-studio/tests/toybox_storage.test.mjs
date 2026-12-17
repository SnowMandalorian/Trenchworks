// Run from Studio: CHROMIUM_PATH=... node tests/toybox_storage.test.mjs
import {readFileSync} from 'node:fs'
import {createRequire, stripTypeScriptTypes} from 'node:module'
const {chromium} = createRequire(import.meta.url)('playwright')
const code = stripTypeScriptTypes(readFileSync('storage.ts','utf8'))
const sourceIdentity = stripTypeScriptTypes(readFileSync(new URL('../toyboxSourceIdentity.ts',import.meta.url),'utf8'))
const toyboxSketch = stripTypeScriptTypes(readFileSync(new URL('../toyboxSketch.ts',import.meta.url),'utf8'))
const referenceData = stripTypeScriptTypes(readFileSync(new URL('../referenceData.ts',import.meta.url),'utf8'))
const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH})
try {
  const page = await browser.newPage()
  await page.route('**/*', route=>route.fulfill(route.request().url().endsWith('storage.js')
    ? {contentType:'application/javascript',body:code}
    : route.request().url().endsWith('/toyboxSourceIdentity') ? {contentType:'application/javascript',body:sourceIdentity}
    : route.request().url().endsWith('/toyboxSketch') ? {contentType:'application/javascript',body:toyboxSketch}
    : route.request().url().endsWith('/referenceData') ? {contentType:'application/javascript',body:referenceData}
    : {contentType:'text/html',body:'<!doctype html><title>Toybox Storage</title>'}))
  await page.goto('https://toybox-storage.invalid/')
  console.log(await page.evaluate(async()=>{
    const {openStore}=await import('/storage.js')
    const check = (ok,what)=>{if(!ok)throw Error(what)}
    const db = await openStore(), peer = await openStore()
    function sample(i) {
      const bytes=new ArrayBuffer(134)
      new DataView(bytes).setUint32(80,1,true)
      new DataView(bytes).setUint32(0,i,true)
      const preview=new Float32Array([0,0,0,1,0,0,0,1,0])
      new Float32Array(bytes,96,9).set(preview)
      return {hash:i.toString(16).padStart(64,'0'),bytes,preview,triangles:1,
        bounds:{min:[0,0,0],max:[1,1,0]}, name:'tile-'+i+'.stl'}
    }
    // Synthetic keys exercise persistence, not hashing (owned by the import worker).
    const first=sample(1), {hash}=first
    await db.putAsset({...first,toybox:{importedAt:1000,sourcePath:'terrain/tile-1.stl'}})
    await Promise.all([
      db.updateToybox(hash,{category:'Walls',tags:[' left ','left','flat']}),
      peer.updateToybox(hash,{lastUsedAt:2000}),
      db.updateToybox(hash,{incrementDuplicate:true}),
      peer.updateToybox(hash,{incrementDuplicate:true}),
      db.putAsset({...first,toybox:{category:'Wrong'}}),
      peer.enrichShelf(hash,{creator:'Studio'})
    ])
    const merged=await db.updateToybox(hash,{lastUsedAt:1500})
    check(merged.importedAt===1000 && merged.lastUsedAt===2000 && merged.duplicateCount===2 &&
      merged.category==='Walls' && merged.tags.join(',')==='left,flat','concurrent writes')
    check(!(await db.getAsset(hash)).toybox,'no local metadata on full source')
    check((await db.getShelf())[0].preview.length===9,'compatibility')
    const bytes=await (await db.getSourceBlob(hash)).arrayBuffer()
    check(new Uint8Array(bytes).every((v,i)=>v===new Uint8Array(first.bytes)[i]),'original unchanged')
    const unknown=sample(2)
    await db.putAsset(unknown)
    const raw = await new Promise((resolve,reject)=>{
      const open=indexedDB.open('iron-foundry-standalone',2)
      open.onsuccess=()=>resolve(open.result)
      open.onerror=()=>reject(open.error)
    })
    localStorage.setItem('ifs:shelf-tags:1:'+unknown.hash,'Legacy, corner')
    await new Promise((resolve,reject)=>{
      const tx=raw.transaction(['shelf','revisions'],'readwrite')
      tx.objectStore('revisions').delete('toybox-v1:'+unknown.hash)
      const {bytes,...rest}=unknown
      tx.objectStore('shelf').put({...rest,byteLength:bytes.byteLength,preview:null})
      tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error)
    })
    raw.close()
    const [hot,cold]=await db.getShelfIndex(new Set([hash]))
    check(hot.preview.length===9 && hot.creator==='Studio','hot asset')
    check(!cold.preview.length && !cold.previewPending && !cold.toybox.importedAt &&
      cold.toybox.tags.join(',')==='Legacy,corner','legacy + invalid preview')
    await db.updateToybox(unknown.hash,{tags:[]})
    await db.rebuildPreview(unknown)
    peer.close()
    db.close()
    const reopened=await openStore()
    const [a,b]=await reopened.getShelfIndex()
    check(a.toybox.category==='Walls' && a.toybox.sourcePath==='terrain/tile-1.stl' &&
      b.previewPending && !b.toybox.tags.length,'reopen and override')
    check((await reopened.getPreview(b.hash)).length===9,'lazy rebuild')
    await reopened.updateToybox(hash,{category:undefined,tags:undefined})
    check(!(await reopened.getShelfIndex())[0].toybox.category,'clear category')
    for(let i=3;i<=2048;i+=32){
      const writes=[]
      for(let j=i;j<i+32 && j<=2048;j++)writes.push(reopened.putAsset(sample(j)))
      await Promise.all(writes)
    }
    let geometryReads=0
    for(const op of ['get','getAll','openCursor']){
      const original=IDBObjectStore.prototype[op]
      IDBObjectStore.prototype[op]=function(...args){
        if(['shelf','sources'].includes(this.name))geometryReads++
        return original.apply(this,args)
      }
    }
    const start=performance.now()
    const rows=await reopened.getShelfIndex()
    const elapsedMs=performance.now()-start
    check(rows.length===2048 && !geometryReads && rows.every(row=>row.previewPending && !row.preview.length),
      'catalog must not fetch source or preview rows')
    reopened.close()
    return {status:'PASS',syntheticRows:rows.length,elapsedMs,geometryReads}
  }))
} finally { await browser.close() }
