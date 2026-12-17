// Node 22.13+ with Playwright + Chromium: node tests/project_storage.test.mjs storage.ts
import { readFileSync, existsSync } from 'node:fs'
import { createRequire, stripTypeScriptTypes } from 'node:module'
const { chromium } = createRequire(import.meta.url)('playwright')
const code = stripTypeScriptTypes(readFileSync(process.argv[2] ?? 'storage.ts', 'utf8'))
const sourceIdentity = stripTypeScriptTypes(readFileSync(new URL('../toyboxSourceIdentity.ts',import.meta.url),'utf8'))
const toyboxSketch = stripTypeScriptTypes(readFileSync(new URL('../toyboxSketch.ts',import.meta.url),'utf8'))
const referenceData = stripTypeScriptTypes(readFileSync(new URL('../referenceData.ts',import.meta.url),'utf8'))
const executablePath = process.env.CHROMIUM_PATH ||
  (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined)
const browser = await chromium.launch({executablePath})
try {
  const page = await browser.newPage()
  await page.route('**/*', route => route.fulfill(route.request().url().endsWith('storage.js')
    ? {contentType: 'application/javascript', body: code}
    : route.request().url().endsWith('/toyboxSourceIdentity') ? {contentType:'application/javascript',body:sourceIdentity}
    : route.request().url().endsWith('/toyboxSketch') ? {contentType:'application/javascript',body:toyboxSketch}
    : route.request().url().endsWith('/referenceData') ? {contentType:'application/javascript',body:referenceData}
    : {contentType: 'text/html', body: '<!doctype html><title>Project tests</title>'}))
  await page.goto('https://project-test.invalid/')
  await page.evaluate(async () => {
    const { openStore, createHistory } = await import('/storage.js')
    const assert = (test, tag) => { if (!test) throw Error(tag) }
    const rejects = async p => { try { await p; return false } catch { return true } }
    const db = await openStore()
    const bytes = new ArrayBuffer(84+50*120001)
    const view = new DataView(bytes)
    view.setUint32(80,120001,true)
    for(let i=84; i<bytes.byteLength; i+=50) {
      view.setFloat32(i+12,1,true)
      view.setFloat32(i+28,1,true)
      view.setFloat32(i+44,1,true)
    }
    const sha = async data => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),
      v=>v.toString(16).padStart(2,'0')).join('')
    const hash = await sha(bytes)
    const original = {name:'mesh.stl',bytes,hash,triangles:120001,
      bounds:{min:[0,0,0],max:[1,1,1]},preview:new Float32Array([1,0,0,0,1,0,0,0,1]),
      sourceUrl:'https://example.org/mesh',creator:'A'}
    await db.putAsset(original)
    const piece = {hash,id:'A',label:'Upper deck',position:[-17,.1,44],scale:1.25,rotation:-15,mirror:true,unwanted:original}
    const scene = {version:1,pieces:[piece],favoriteHashes:[hash]}
    await db.saveScene(scene)
    await db.saveNote('refusal','leave previous notes alone')
    const history = createHistory(scene)
    history.commit({...scene,pieces:[{...piece,label:'Deck'}]})
    assert(history.undo().pieces[0].label==='Upper deck','label undo')
    assert(history.redo().pieces[0].label==='Deck','label redo')
    for (const label of ['',' ',' bad','x'.repeat(65),'a\0b','\u202eabc',7]) {
      const bad = {...scene,pieces:[{...piece,label}]}
      assert(await rejects(db.saveScene(bad)), 'label validation')
      assert(await rejects(db.saveProject('Invalid',bad)), 'project label validation')
    }
    for (const name of [' ', 'x'.repeat(65), 'a\nb', 'a\u2066b'])
      assert(await rejects(db.saveProject(name, scene)), 'name validation')
    assert(await rejects(db.saveProject('Missing',{...scene,pieces:[{...piece,hash:'0'.repeat(64)}]})), 'missing ref')
    assert(await rejects(db.saveProject('Bad size',{...scene,pieces:[{...piece,scale:101}]})), 'bad scale')
    const spy = IDBObjectStore.prototype.get
    IDBObjectStore.prototype.get = function (key) {
      if (['shelf','sources'].includes(this.name)) throw Error('No preview or STL reads while saving')
      return spy.call(this,key)
    }
    const saving = db.saveProject('  Cathedral  ',scene)
    piece.position[1]=26
    const first = await saving
    const second = await db.saveProject('Cathedral',scene)
    assert(first.id!==second.id && first.name==='Cathedral' && first.pieces[0].position[1]===.1,'independent versions')
    first.pieces[0].position[1]=100
    assert((await db.readProject(first.id)).pieces[0].position[1]===.1,'not mutable')
    assert(!('unwanted' in second.pieces[0]) && !('favoriteHashes' in second),'no geometry, no shelf state')
    IDBObjectStore.prototype.get = spy

    const objectStore = IDBTransaction.prototype.objectStore
    IDBTransaction.prototype.objectStore = function(name) {
      if (name!=='shelf') throw Error('Refresh may only touch previews')
      return objectStore.call(this,name)
    }
    const preview = new Float32Array([0,1,0,0,0,1,1,0,0])
    const newer = {...original,preview,name:'renamed.stl',creator:'B',sourceUrl:'https://example.org/new'}
    for (const patch of [{hash:'a'.repeat(64)},{triangles:120000},{triangles:120002},{bytes:new ArrayBuffer(84)},
      {bounds:{min:[0,-1,0],max:[1,1,1]}},{bounds:{min:[0,0,0],max:[1,1,.9]}},
      {preview:new Float32Array(8)},{preview:new Float32Array(9).fill(NaN)},
      {preview:new Float32Array(9*120001)}])
      assert(await db.refreshPreview({...newer,...patch})===undefined,'refuse incompatible refresh')
    assert((await db.getShelf())[0].preview[0]===1,'no partial change')
    const refreshing = db.refreshPreview(newer)
    preview.fill(13)
    const refreshed = await refreshing
    assert(refreshed.creator==='A' && refreshed.name===original.name && refreshed.sourceUrl===original.sourceUrl &&
      refreshed.preview[0]===0 && refreshed.preview[1]===1,'only preview changed')
    IDBTransaction.prototype.objectStore = objectStore
    db.close()

    // One malformed saved version must not prevent opening healthy neighbors.
    const req = r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})
    const raw = await req(indexedDB.open('iron-foundry-standalone'))
    await req(raw.transaction('revisions','readwrite').objectStore('revisions').add({bad:true},'table-v1:broken'))
    raw.close()
    const reopened = await openStore()
    const list = await reopened.listProjects()
    assert(list.unreadable===1 && list.projects.length===2,'only valid layouts listed')
    assert((await reopened.readProject(second.id)).pieces[0].position[1]===26,'second layout readable')
    assert((await reopened.getNote('refusal'))==='leave previous notes alone','notes preserved')
    assert(await sha((await reopened.getAsset(hash)).bytes)===hash,'source preserved')
    assert((await reopened.getShelf())[0].preview[1]===1,'refresh survived')
    const active = await reopened.loadScene()
    assert(active.pieces[0].label==='Upper deck' && active.pieces[0].position[1]===.1 &&
      active.favoriteHashes[0]===hash,'active table, labels and favorites preserved')
    const guide = {hash:'reference:guard', id:'r', locked:true, position:[4,10,20],rotation:90,scale:1,mirror:false}
    const mixed = {...active,pieces:[...active.pieces,guide]}
    const savedMixed = await reopened.saveProject('With figures',mixed)
    await reopened.saveScene(mixed)
    reopened.close()
    const db2 = await openStore()
    const project = await db2.readProject(savedMixed.id)
    assert(project.pieces[1].locked && project.pieces[1].hash===guide.hash,'locked reference survives project save')
    assert((await db2.loadScene()).pieces[1].position[2]===20,'reference autosave')
    assert((await db2.getShelf()).length===1 && await db2.getSourceBlob(guide.hash)===null,'no printable source')
    db2.close()
  })
  console.log('PASS: project versions, names, isolated corrupt row, labels/undo, metadata-only save, preview-only dense refresh, original SHA-256')
} finally {
  await browser.close()
}
