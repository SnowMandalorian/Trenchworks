// Node 22.13+ with Playwright + Chromium: node tests/storage.test.mjs src/storage.ts
import { readFileSync, existsSync } from 'node:fs'
import { createRequire, stripTypeScriptTypes } from 'node:module'
const { chromium } = createRequire(import.meta.url)('playwright')
const code = stripTypeScriptTypes(readFileSync(process.argv[2] ?? 'storage.ts', 'utf8'))
const sourceIdentity = stripTypeScriptTypes(readFileSync(new URL('../toyboxSourceIdentity.ts',import.meta.url),'utf8'))
const toyboxSketch = stripTypeScriptTypes(readFileSync(new URL('../toyboxSketch.ts',import.meta.url),'utf8'))
const referenceData = stripTypeScriptTypes(readFileSync(new URL('../referenceData.ts',import.meta.url),'utf8'))
const executablePath = process.env.CHROMIUM_PATH ||
  (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined)
const browser = await chromium.launch({ executablePath })
try {
  const page = await browser.newPage()
  await page.route('**/*', route => route.fulfill(route.request().url().endsWith('storage.js')
    ? { contentType: 'application/javascript', body: code }
    : route.request().url().endsWith('/toyboxSourceIdentity') ? {contentType:'application/javascript',body:sourceIdentity}
    : route.request().url().endsWith('/toyboxSketch') ? {contentType:'application/javascript',body:toyboxSketch}
    : route.request().url().endsWith('/referenceData') ? {contentType:'application/javascript',body:referenceData}
    : { contentType: 'text/html', body: '<!doctype html><title>Storage tests</title>' }))
  await page.goto('https://storage-test.invalid/')
  await page.evaluate(async () => {
    const { openStore, createHistory } = await import('/storage.js')
    const check = (test, name) => { if (!test) throw new Error(name) }
    const db = await openStore()
    check(await db.loadScene() === null, 'new profile')
    const bytes = new ArrayBuffer(134)
    const view = new DataView(bytes)
    view.setUint32(80, 1, true)
    view.setFloat32(92, 1, true)
    view.setFloat32(108, 1, true)
    view.setFloat32(124, 1, true)
    view.setUint16(132, 0xabcd, true)
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
      b => b.toString(16).padStart(2, '0')).join('')
    const asset = { name: 'one.stl', hash, bytes, triangles: 1,
      bounds: { min: [0, 0, 0], max: [1, 1, 0] },
      preview: new Float32Array([0,0,0, 1,0,0, 0,1,0]) }
    await db.putAsset(asset)
    await db.putAsset({ ...asset, name: 'another-name.stl' })
    const scene = x => ({ version: 1, favoriteHashes: [hash],
      pieces: [{ id: 'first', hash, position: [x, 4, 2], scale: 1.1, rotation: 90, mirror: true,
        accidentalExtra: asset }] })
    const original = scene(0)
    const history = createHistory(original, 2)
    history.commit(scene(1)); history.commit(scene(2)); history.commit(scene(3))
    check(history.undo().pieces[0].position[0] === 2, 'undo one')
    const old = history.undo()
    check(old.pieces[0].position[0] === 1 && history.undo() === null, 'bounded history')
    old.pieces[0].position[0] = 400
    check(history.redo().pieces[0].position[0] === 2 && history.canRedo, 'redo')
    history.commit(scene(2))
    check(history.canRedo, 'identical commit preserves redo')
    history.commit(scene(5))
    check(!history.canRedo && history.redo() === null, 'new edit discards redo')
    history.undo()
    check(history.undo().pieces[0].position[0] === 1, 'undo snapshots isolated')
    const pending = db.saveScene(original)
    original.pieces[0].position[0] = 400
    await pending
    check((await db.loadScene()).pieces[0].position[0] === 0, 'save captured at invocation')
    await Promise.all([db.saveScene(scene(1)), db.saveScene(scene(2)), db.saveScene(scene(2))])
    view.setUint16(132, 0, true)
    asset.preview.fill(0)
    db.close()
  })
  await page.reload()
  await page.evaluate(async () => {
    const { openStore } = await import('/storage.js')
    const check = (test, name) => { if (!test) throw new Error(name) }
    const db = await openStore()
    const store = IDBTransaction.prototype.objectStore
    let sources = 0
    IDBTransaction.prototype.objectStore = function(name) {
      if (name === 'sources') sources++
      return store.call(this, name)
    }
    try {
      const [entry] = await db.getShelf()
      await db.loadScene()
      check(!sources && entry.byteLength === 134 && !('bytes' in entry) && !('source' in entry)
        && entry.preview instanceof Float32Array, 'startup never opens original source store')
      check(await db.getAsset('0'.repeat(64)) === null && sources === 0, 'missing asset')
      const loaded = await db.getAsset(entry.hash)
      check(loaded.bytes.byteLength === entry.byteLength && sources === 1, 'one source fetched')
    } finally { IDBTransaction.prototype.objectStore = store }
    const assets = await db.getAssets()
    const a = assets[0]
    check(assets.length === 1 && a.name === 'one.stl', 'dedupe retains original')
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', a.bytes)),
      b => b.toString(16).padStart(2, '0')).join('')
    check(hash === a.hash && new DataView(a.bytes).getUint16(132, true) === 0xabcd, 'exact source')
    check(a.preview instanceof Float32Array && a.preview[3] === 1, 'typed preview')
    const scene = await db.loadScene()
    check(scene.pieces[0].position[0] === 2 && scene.favoriteHashes[0] === hash, 'latest + favorite')
    check(!('accidentalExtra' in scene.pieces[0]), 'no mesh in scene')
    for (const patch of [{ position: [0, NaN, 0] }, { hash: 'b'.repeat(64) }, { scale: 0 }]) {
      const invalid = { ...scene, pieces: [{ ...scene.pieces[0], ...patch }] }
      check(await db.saveScene(invalid).then(() => false, () => true), 'invalid scene rejected')
      check((await db.loadScene()).pieces[0].position[0] === 2, 'invalid write isolated')
    }
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (row, key) {
      if (key === 'active') throw new Error('injected mid-save failure')
      return put.call(this, row, key)
    }
    const blank = { version: 1, pieces: [], favoriteHashes: [] }
    try {
      check(await db.saveScene(blank).then(() => false, () => true), 'aborts on failure')
    } finally { IDBObjectStore.prototype.put = put }
    check((await db.loadScene()).pieces[0].position[0] === 2, 'active retained after abort')
    async function corrupt(key) {
      const open = indexedDB.open('iron-foundry-standalone')
      const raw = await new Promise((resolve, reject) => {
        open.onsuccess = () => resolve(open.result)
        open.onerror = () => reject(open.error)
      })
      const tx = raw.transaction('revisions', 'readwrite')
      tx.objectStore('revisions').put({ version: -1 }, key)
      await new Promise((resolve, reject) => {
        tx.oncomplete = resolve
        tx.onabort = () => reject(tx.error)
      })
      raw.close()
    }
    await corrupt('active')
    check((await db.loadScene()).pieces[0].position[0] === 1, 'recovery survived aborted write')
    await db.saveScene(blank)
    await corrupt('active')
    check((await db.loadScene()).pieces[0].position[0] === 1, 'bad active never copied over recovery')
    await corrupt('recovery')
    check(await db.loadScene().then(() => false, () => true), 'do not silently reset unreadable data')
    db.close()
  })
  // Separate origin to simulate upgrading a workspace from the combined v1 format.
  await page.goto('https://migration-test.invalid/')
  await page.evaluate(async () => {
    const { openStore } = await import('/storage.js')
    const hash = 'a'.repeat(64)
    const raw = await new Promise((resolve, reject) => {
      const req = indexedDB.open('iron-foundry-standalone', 1)
      req.onupgradeneeded = () => {
        const sources = req.result.createObjectStore('sources', { keyPath: 'hash' })
        req.result.createObjectStore('revisions').put(
          { version: 1, pieces: [], favoriteHashes: [hash] }, 'active')
        sources.add({ hash, source: new Blob([Uint8Array.of(13, 69)]), name: 'migration.stl',
          triangles: 1, bounds: {min: [0,0,0], max:[1,1,1]}, preview: new Float32Array(9) })
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
    raw.close()
    const db = await openStore()
    const [row] = await db.getShelf()
    const asset = await db.getAsset(hash)
    if (row.byteLength !== 2 || row.hash !== hash || new Uint8Array(asset.bytes)[1] !== 69 ||
        (await db.loadScene()).favoriteHashes[0] !== hash) throw new Error('v1 migration')
    db.close()
  })
  console.log('PASS: IndexedDB upgrade, lazy shelf, reopen, exact STL, preview, dedupe, favorites, snapshots, bounded history, autosave ordering, abort and recovery')
} finally {
  await browser.close()
}
