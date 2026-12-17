import {isReference} from './referenceData'
import {buildVisualSketch} from './toyboxSketch'
import type { ToyboxMeta } from './toyboxStorage'
import type { AssetData } from './assets'
import type { WorkingCopy, DenseAction } from './denseRun'

export type DenseRecord = WorkingCopy & { id: string; name: string; op: DenseAction }
export type CheckNote = 'refusal' | 'cancel'

function validateCopy(row: DenseRecord) {
  if (!row || !sourceHash(row.sha256) || !sourceHash(row.sourceSha256) ||
      !Number.isSafeInteger(row.facets) || row.facets <= 0 || row.facets > 5_000_000 ||
      !(row.file instanceof Blob) || row.file.size !== 84 + 50 * row.facets ||
      typeof row.id !== 'string' || !row.id || typeof row.name !== 'string' || !row.name ||
      !vector(row.bounds?.min) || !vector(row.bounds?.max) ||
      !Number.isFinite(row.op?.z) ||
      (row.op.kind === 'crop' ? !Number.isFinite(row.op.maxZ) || row.op.maxZ <= row.op.z
        : row.op.kind !== 'cut' || !['above','below'].includes(row.op.keep))) {
    throw new Error('Unreadable dense working copy.')
  }
  return row
}

type Vec3 = [number, number, number]
export type SavedScene = {
  version: 1
  pieces: {
    id: string
    locked?: boolean
    hash: string
    label?: string
    group?: string
    position: Vec3
    rotation: number
    scale: number
    mirror: boolean
  }[]
  favoriteHashes: string[]
}

const safeName = (s: unknown): s is string =>
  typeof s === 'string' && s.length > 0 && s.length <= 64 && s.trim() === s &&
  !/[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/.test(s)

const sourceHash = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s)
const vector = (a: unknown): a is Vec3 =>
  Array.isArray(a) && a.length === 3 && [a[0], a[1], a[2]].every(Number.isFinite)

// Whitelist fields on both ingress and egress. A UI object containing mesh data
// or an attached source buffer must never drag it into undo or autosave.
function snapshot(scene: SavedScene, known?: Set<IDBValidKey>): SavedScene {
  const validHash = (h: string) => sourceHash(h) && (!known || known.has(h))
  if (scene?.version !== 1 || !Array.isArray(scene.pieces) ||
      !Array.isArray(scene.favoriteHashes) || !Array.from(scene.favoriteHashes).every(validHash)) {
    throw new Error('Invalid project or unknown favorite source.')
  }
  const ids = new Set<string>()
  return {
    version: 1,
    pieces: Array.from(scene.pieces, p => {
      const reference = isReference(p?.hash)
      if (!p || typeof p.id !== 'string' || !p.id || ids.has(p.id) ||
          (reference ? (p.group !== undefined || p.scale !== 1 || p.mirror ||
            (p.locked !== undefined && typeof p.locked !== 'boolean')) : !validHash(p.hash)) ||
          (p.label !== undefined && !safeName(p.label)) || (p.group!==undefined&&!safeName(p.group)) ||
          !vector(p.position) || !Number.isFinite(p.rotation) || !Number.isFinite(p.scale) ||
          p.scale <= 0 || typeof p.mirror !== 'boolean') {
        throw new Error('Invalid placement or missing STL. The last saved project was not replaced.')
      }
      ids.add(p.id)
      return {
        ...(reference && p.locked ? {locked:true} : {}),
        id: p.id, hash: p.hash, ...(p.group?{group:p.group}:{}), ...(p.label === undefined ? {} : {label: p.label}), position: [...p.position] as Vec3,
        rotation: p.rotation, scale: p.scale, mirror: p.mirror,
      }
    }),
    favoriteHashes: [...new Set(scene.favoriteHashes)],
  }
}

// Use exactly the same ordered fields as persistence. User-facing equality
// compares group membership, not random group IDs. During open, any change
// to the stored projection must invalidate the review, including renamed IDs.
export function layoutKey(pieces: SavedScene['pieces'], mode: 'membership' | 'stored') {
  const copy = snapshot({version: 1, pieces, favoriteHashes: []}).pieces
  if (mode === 'membership') {
    const labels = new Map<string, string>()
    for (const p of copy) {
      if (p.group === undefined) continue
      if (!labels.has(p.group)) labels.set(p.group, String(labels.size))
      p.group = labels.get(p.group)!
    }
  }
  return JSON.stringify(copy)
}

export function createHistory(initial: SavedScene, limit = 64) {
  if (!Number.isSafeInteger(limit) || limit < 1) throw new RangeError('Invalid undo limit.')
  const states = [snapshot(initial)]
  let cursor = 0
  return {
    get canUndo() { return cursor > 0 },
    get canRedo() { return cursor + 1 < states.length },
    commit(scene: SavedScene) {
      const next = snapshot(scene)
      if (JSON.stringify(next) === JSON.stringify(states[cursor])) return
      states.splice(cursor + 1, states.length, next)
      if (states.length > limit + 1) states.shift()
      cursor = states.length - 1
    },
    undo() { return cursor > 0 ? snapshot(states[--cursor]!) : null },
    redo() { return cursor + 1 < states.length ? snapshot(states[++cursor]!) : null },
  }
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

// Only await requests issued by this transaction inside work. File reads,
// hashing and other long-running work must happen outside it.
async function transaction<T>(
  db: IDBDatabase, stores: string[], mode: 'readonly' | 'readwrite',
  work: (tx: IDBTransaction) => Promise<T>,
): Promise<T> {
  const tx = db.transaction(stores, mode, { durability: 'strict' })
  const done = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error ?? new Error('Storage transaction aborted.'))
  })
  try {
    const result = await work(tx)
    await done // request success alone does not guarantee commit
    return result
  } catch (error) {
    try { tx.abort() } catch { /* already ended */ }
    await done.catch(() => {})
    throw error
  }
}

export type ShelfAsset = Omit<AssetData, 'bytes'> & { byteLength: number; previewPending?: boolean; visualSketch?: Uint8Array }

// One small materialized index per immutable hash. No new DB version: older
// builds can still read sources and projects; rows they import are backfilled
// on the next cold open. Keep per-asset settings separate from scene undo.
const indexPrefix = 'toybox-v1:'
type ShelfIndex = Omit<ShelfAsset, 'preview'> & { previewPending: boolean }

function oldTags(hash: string): ToyboxMeta {
  try {
    const raw = localStorage.getItem('ifs:shelf-tags:1:' + hash)
    if (raw?.trim()) return {tags:raw.slice(0,240).split(/[,;\n]/).map(t=>t.trim()).filter(Boolean)}
  } catch { /* localStorage may be disabled while IndexedDB is available */ }
  return {}
}

import {mergeVerifiedSources} from './toyboxSourceIdentity'
function metadata(value: ToyboxMeta): ToyboxMeta {
  const meta: ToyboxMeta = {}
  for (const key of ['lastUsedAt','importedAt'] as const) {
    const n = value[key]
    if (n !== undefined && Number.isSafeInteger(n) && n > 0 && n <= 8640000000000000) meta[key] = n
  }
  const copies = value.duplicateCount
  if (copies !== undefined && Number.isSafeInteger(copies) && copies >= 0) meta.duplicateCount = copies
  if (Array.isArray(value.sourceEntryIds)) meta.sourceEntryIds=[...new Set(value.sourceEntryIds.filter(v=>sourceHash(v)))].slice(-64)
  if (Array.isArray(value.verifiedSources)) meta.verifiedSources=mergeVerifiedSources([],value.verifiedSources.flatMap(r=>
    r && sourceHash(r.key) && sourceHash(r.version) && Number.isSafeInteger(r.checkedAt) && r.checkedAt>0 &&
      typeof r.path==='string' && r.path.trim() ? [{key:r.key,version:r.version,path:r.path.slice(0,4096),checkedAt:r.checkedAt}] : []))
  if (typeof value.sourcePath === 'string') meta.sourcePath = value.sourcePath.trim().slice(0,4096)
  if (typeof value.category === 'string' && value.category.trim()) meta.category = value.category.trim().slice(0,160)
  if (Array.isArray(value.tags)) {
    const tags = value.tags.filter(t => typeof t === 'string').map(t => t.trim().slice(0,240)).filter(Boolean)
    meta.tags = [...new Set(tags)].slice(0,128)
  }
  return meta
}

function header(row: ShelfAsset, meta: ToyboxMeta, available: boolean): ShelfIndex {
  const {hash,name,byteLength,bounds,triangles,creator,sourceUrl,catalog,edit} = row
  return { hash,name,byteLength,bounds,triangles,creator,sourceUrl,catalog,edit,
    previewPending: available, visualSketch:available?buildVisualSketch(row.preview,bounds):undefined, toybox: metadata(meta) }
}

async function indexAsset(tx: IDBTransaction, row: ShelfAsset, initial?: ToyboxMeta): Promise<ShelfAsset> {
  const revisions = tx.objectStore('revisions'), key = indexPrefix + row.hash
  const prior: ShelfIndex | undefined = initial ? undefined : await request(revisions.get(key))
  const index = header(row, initial ?? prior?.toybox ?? oldTags(row.hash), row.preview.length > 0)
  await request(revisions.put(index, key))
  return {...row, toybox:index.toybox}
}

function checkAssetMetadata(a: ShelfAsset) {
  if (!a || !sourceHash(a.hash) || typeof a.name !== 'string' || !a.name ||
      !Number.isSafeInteger(a.byteLength) || a.byteLength <= 0 ||
      !Number.isSafeInteger(a.triangles) || a.triangles <= 0 ||
      !vector(a.bounds?.min) || !vector(a.bounds?.max) ||
      a.bounds.min.some((v, i) => v > a.bounds.max[i]!)) {
    throw new Error('Invalid source or preview in the local library.')
  }
}

function validPreview(a: ShelfAsset) {
  return a.preview instanceof Float32Array && a.preview.length > 0 &&
    a.preview.length % 9 === 0 && a.preview.length / 9 <= a.triangles &&
    a.preview.every(Number.isFinite)
}

function checkAsset(a: ShelfAsset) {
  checkAssetMetadata(a)
  if (!validPreview(a)) throw new Error('Invalid display preview in the local library.')
}

// An empty sample explicitly means "preview unavailable" in memory only.
// Preserve the hash, original bytes, metadata, favorites and layout references.
function displayAsset(a: ShelfAsset) {
  checkAssetMetadata(a)
  return validPreview(a) ? a : {...a, preview: new Float32Array(0)}
}

function restore(value: SavedScene | undefined, keys: Set<IDBValidKey>) {
  try { return value && snapshot(value, keys) } catch { return undefined }
}

// Immutable, local, named arrangements. Reuse the existing revision store to
// keep v2 profiles and the original app mutually readable. A checkpoint refers
// only to original hashes, never the transient check result or a preview mesh.
export type LocalProject = {
  id: string
  name: string
  created: number
  rescue: boolean
  pieces: SavedScene['pieces']
}

const projectPrefix = 'table-v1:'
const projectKey = (id: string) => {
  if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)) throw Error('Invalid project ID.')
  return projectPrefix + id
}
function readProject(row: LocalProject, known?: Set<IDBValidKey>): LocalProject {
  if (!row || !safeName(row.name) || !Number.isSafeInteger(row.created) ||
      row.created < 1 || !Number.isFinite(new Date(row.created).getTime()) ||
      typeof row.rescue !== 'boolean') throw Error('Invalid project.')
  projectKey(row.id)
  const {pieces} = snapshot({version:1, pieces:row.pieces, favoriteHashes:[]}, known)
  if (!pieces.length || pieces.some(p => p.scale < .01 || p.scale > 100)) throw Error('Invalid project size.')
  return {id:row.id, name:row.name, created:row.created, rescue:row.rescue, pieces}
}

export async function openStore() {
  const opening = indexedDB.open('iron-foundry-standalone', 2)
  opening.onupgradeneeded = event => {
    const db = opening.result
    const shelf = db.createObjectStore('shelf', { keyPath: 'hash' })
    if (event.oldVersion === 0) {
      db.createObjectStore('sources', { keyPath: 'hash' })
      db.createObjectStore('revisions')
      return
    }
    // v1 kept a Blob handle alongside the preview. Split them in one version
    // transaction, preserving the handles rather than decoding/rebuilding STLs.
    const scan = opening.transaction!.objectStore('sources').openCursor()
    scan.onsuccess = () => {
      const cursor = scan.result
      if (!cursor) return
      const { source, hash, name, preview, triangles, bounds } = cursor.value
      const entry = { name, hash, preview, triangles, bounds, byteLength: source.size }
      checkAsset(entry)
      shelf.add(entry)
      cursor.update({ hash, source })
      cursor.continue()
    }
  }
  const db = await request(opening)
  db.onversionchange = () => db.close()

  async function getAsset(hash: string): Promise<AssetData | null> {
    const pair = await transaction(db, ['shelf', 'sources'], 'readonly', async tx => {
      const entry: ShelfAsset | undefined = await request(tx.objectStore('shelf').get(hash))
      if (!entry) return null
      const display = displayAsset(entry)
      const source: Blob | undefined = (await request(tx.objectStore('sources').get(hash)))?.source
      if (!(source instanceof Blob) || source.size !== entry.byteLength) {
        throw new Error('Original STL missing or incomplete: ' + entry.name)
      }
      return { entry: display, source }
    })
    if (!pair) return null
    const { hash: key, name, preview, triangles, bounds, creator, sourceUrl, edit, catalog } = pair.entry
    return { hash: key, name, preview, triangles, bounds, creator, sourceUrl, edit, catalog, bytes: await pair.source.arrayBuffer() }
  }

  return {
    close: () => db.close(),
    async loadDiscoveryCatalog():Promise<string|undefined>{
      const csv=await transaction(db,['revisions'],'readonly',tx=>request(tx.objectStore('revisions').get('toybox:discovery-catalog:1')))
      return typeof csv==='string'&&csv.length<=4*1024*1024?csv:undefined
    },
    async saveDiscoveryCatalog(csv:string){
      if(typeof csv!=='string'||csv.length>4*1024*1024)throw Error('Catalog too large.')
      await transaction(db,['revisions'],'readwrite',tx=>request(tx.objectStore('revisions').put(csv,'toybox:discovery-catalog:1')))
    },
    async saveProject(name: string, scene: SavedScene, rescue = false): Promise<LocalProject> {
      // Freeze only the table. Favorites belong to the local library, not a project.
      const row = readProject({id:crypto.randomUUID(), name:name.trim(), created:Date.now(),
        rescue, pieces:scene.pieces})
      await transaction(db, ['revisions','shelf','sources'], 'readwrite', async tx => {
        const shelf = tx.objectStore('shelf'), sources = tx.objectStore('sources')
        // Keys only: neither preview nor original buffers are fetched while saving.
        for (const hash of new Set(row.pieces.map(p => p.hash))) {
          if (isReference(hash)) continue
          if (await request(shelf.getKey(hash)) !== hash || await request(sources.getKey(hash)) !== hash)
            throw Error('A project source is missing.')
        }
        // Even same-name saves always append, never edit a prior version.
        await request(tx.objectStore('revisions').add(row, projectKey(row.id)))
      })
      return row
    },
    async listProjects() {
      const rows: LocalProject[] = await transaction(db, ['revisions'], 'readonly', tx =>
        request(tx.objectStore('revisions').getAll(IDBKeyRange.bound(projectPrefix, projectPrefix + '\uffff'))))
      const projects: LocalProject[] = []
      for (const row of rows) {
        try { projects.push(readProject(row)) } catch { /* Bad records stay untouched and are counted. */ }
      }
      projects.sort((a,b) => b.created-a.created || a.id.localeCompare(b.id))
      return {projects, unreadable:rows.length-projects.length}
    },
    async readProject(id: string): Promise<LocalProject> {
      const key = projectKey(id)
      return transaction(db, ['revisions','shelf'], 'readonly', async tx => {
        const row = await request(tx.objectStore('revisions').get(key))
        if (row?.id !== id) throw Error('Project unavailable.')
        return readProject(row, new Set(await request(tx.objectStore('shelf').getAllKeys())))
      })
    },
    // A single, separate working file. Never put it in the Shelf, placement or
    // undo chain. add() is intentional: another window may have filled the slot.
    async getDenseCopy(): Promise<DenseRecord | null> {
      const row = await transaction(db, ['revisions'], 'readonly',
        tx => request(tx.objectStore('revisions').get('dense-copy')))
      return row === undefined ? null : validateCopy(row)
    },
    async saveDenseCopy(copy: DenseRecord) {
      validateCopy(copy)
      await transaction(db, ['revisions'], 'readwrite',
        tx => request(tx.objectStore('revisions').add(copy, 'dense-copy')))
    },
    async discardDenseCopy(id: string) {
      await transaction(db, ['revisions'], 'readwrite', async tx => {
        const store = tx.objectStore('revisions')
        const copy = validateCopy(await request(store.get('dense-copy')))
        if (copy.id !== id) throw new Error('Tray changed in another window.')
        await request(store.delete('dense-copy'))
      })
    },
    // Bounded, typed History, with no geometry or file handles attached.
    async saveNote(kind: CheckNote, text: string) {
      await transaction(db, ['revisions'], 'readwrite',
        tx => request(tx.objectStore('revisions').put(text, 'check-' + kind)))
    },
    async getNote(kind: CheckNote): Promise<string> {
      const text = await transaction(db, ['revisions'], 'readonly',
        tx => request(tx.objectStore('revisions').get('check-' + kind)))
      return typeof text === 'string' ? text : ''
    },
    async getSourceBlob(hash:string):Promise<Blob|null>{
      if(!sourceHash(hash))return null;
      const rec=await transaction(db,['sources'],'readonly',tx=>request(tx.objectStore('sources').get(hash)));
      return rec?.source instanceof Blob?rec.source:null;
    },
    async putAsset(asset: AssetData) {
      const local = metadata(asset.toybox ?? {})
      local.importedAt ??= Date.now()
      // The import worker already hashed these bytes. Blob captures an immutable
      // copy without converting the full source into a JS string or a mesh.
      const { name, hash, bytes, preview, triangles, bounds, creator, sourceUrl, edit, catalog } = asset
      if (!(bytes instanceof ArrayBuffer)) throw new Error('Missing original STL bytes.')
      const entry = { name, hash, byteLength: bytes.byteLength, preview: preview.slice(),
        triangles, bounds: structuredClone(bounds), creator, sourceUrl, edit, catalog }
      checkAsset(entry)
      const source = new Blob([bytes])
      await transaction(db, ['shelf', 'sources', 'revisions'], 'readwrite', async tx => {
        const store = tx.objectStore('sources')
        if (await request(store.getKey(hash)) !== undefined) return
        await request(store.add({ hash, source }))
        await request(tx.objectStore('shelf').add(entry))
        await indexAsset(tx,entry,local)
      })
    },
    // Caller re-inspected an explicitly reimported dense STL in the asset worker.
    // Only swap its display triangles. Never re-store or decode the original.
    async refreshPreview(asset: AssetData): Promise<ShelfAsset | undefined> {
      if (!sourceHash(asset.hash) || asset.triangles <= 120_000 ||
          !(asset.preview instanceof Float32Array) || asset.preview.length > 120_000 * 9 ||
          !(asset.bytes instanceof ArrayBuffer) || !vector(asset.bounds?.min) ||
          !vector(asset.bounds?.max)) return
      const {hash, triangles, bounds, bytes} = asset
      const min = [...bounds.min], max = [...bounds.max], byteLength = bytes.byteLength
      const preview = asset.preview.slice()
      if (!preview.length || preview.length % 9 || !preview.every(Number.isFinite)) return
      return transaction(db, ['shelf'], 'readwrite', async tx => {
        const shelf = tx.objectStore('shelf')
        const old: ShelfAsset | undefined = await request(shelf.get(hash))
        if (!old || !validPreview(old) || old.hash !== hash || old.byteLength !== byteLength || old.triangles !== triangles ||
            min.some((v,i) => v !== old.bounds.min[i]) || max.some((v,i) => v !== old.bounds.max[i])) return
        const next = {...old, preview}
        checkAsset(next)
        await request(shelf.put(next))
        return next
      })
    },
    // Called only after re-inspecting the collection STL and matching its digest.
    // Fill gaps left by older versions and standalone imports; never touch the
    // original blob, replace attribution or pair a known creator with a rival URL.
    async enrichShelf(hash: string, meta: Pick<AssetData, 'creator'|'sourceUrl'|'catalog'>) {
      return transaction(db, ['shelf','revisions'], 'readwrite', async tx => {
        const rows = tx.objectStore('shelf')
        const a: ShelfAsset | undefined = await request(rows.get(hash))
        if (!a || a.edit || (a.creator && meta.creator && a.creator !== meta.creator) ||
            (a.sourceUrl && meta.sourceUrl && a.sourceUrl !== meta.sourceUrl)) return
        const b = a.catalog, c = meta.catalog
        const catalog = c ? {
          title: b?.title || c.title, category: b?.category || c.category,
          tags: b?.tags.length ? b.tags : c.tags,
          collections: b?.collections.length ? b.collections : c.collections,
        } : b
        const creator = a.creator || meta.creator, sourceUrl = a.sourceUrl || meta.sourceUrl
        if (creator === a.creator && sourceUrl === a.sourceUrl &&
            JSON.stringify(catalog) === JSON.stringify(b)) return
        const enriched = { ...a, creator, sourceUrl, catalog }
        await request(rows.put(enriched))
        return indexAsset(tx,enriched)
      })
    },
    // Called only with the inspection of the local source Blob, after its
    // computed digest matches the requested Shelf key. Never write sources or
    // project revisions, and do not replace a healthy preview (including another
    // window's just-rebuilt preview).
    async rebuildPreview(asset: AssetData): Promise<ShelfAsset> {
      const {hash, triangles, bounds, preview, bytes} = asset
      const replacement = {hash, name:asset.name, triangles, bounds, preview:preview.slice(), byteLength:bytes.byteLength}
      checkAsset(replacement)
      return transaction(db, ['shelf','revisions'], 'readwrite', async tx => {
        const shelf = tx.objectStore('shelf')
        const old: ShelfAsset = await request(shelf.get(hash))
        checkAssetMetadata(old)
        if (old.hash !== hash || old.byteLength !== replacement.byteLength || old.triangles !== triangles ||
            old.bounds.min.some((v,i) => v !== bounds.min[i] || old.bounds.max[i] !== bounds.max[i]))
          throw new Error('Saved dimensions no longer match the original STL.')
        if (validPreview(old)) return indexAsset(tx,old)
        const next = {...old, preview:replacement.preview}
        await request(shelf.put(next))
        return indexAsset(tx,next)
      })
    },
    async updateToybox(hash:string, patch:ToyboxMeta & {incrementDuplicate?:boolean}):Promise<ToyboxMeta> {
      if (!sourceHash(hash)) throw Error('Invalid Shelf identity.')
      const changes = structuredClone(patch)
      // Read, merge, commit in a single write transaction. A simultaneous
      // placement or re-import must not roll back a tag edit in another window.
      return transaction(db, ['shelf','revisions'], 'readwrite', async tx => {
        const rows = tx.objectStore('shelf'), revisions = tx.objectStore('revisions')
        if (await request(rows.getKey(hash)) !== hash) throw Error('Model is not on the Shelf.')
        const key = indexPrefix + hash
        let index: ShelfIndex | undefined = await request(revisions.get(key))
        if (!index || index.hash !== hash) {
          const row = displayAsset(await request(rows.get(hash)))
          index = header(row, oldTags(hash), !!row.preview.length)
        }
        const old = index.toybox ?? {}
        const next = metadata({...old,...changes})
        if (old.importedAt) next.importedAt = old.importedAt
        if (old.lastUsedAt) next.lastUsedAt = Math.max(old.lastUsedAt,next.lastUsedAt ?? 0)
        if (changes.verifiedSources) next.verifiedSources=mergeVerifiedSources(old.verifiedSources??[],next.verifiedSources??[])
        if (changes.sourceEntryIds) next.sourceEntryIds=[...new Set([...(old.sourceEntryIds??[]),...(next.sourceEntryIds??[])])].slice(-64)
        if (changes.incrementDuplicate) next.duplicateCount = (old.duplicateCount ?? 0) + 1
        await request(revisions.put({...index,toybox:next},key))
        return next
      })
    },
    async getShelfIndex(hotHashes:ReadonlySet<string> = new Set()):Promise<ShelfAsset[]> {
      const {keys,index} = await transaction(db,['shelf','revisions'],'readonly',async tx => {
        const keys = await request(tx.objectStore('shelf').getAllKeys())
        const range = IDBKeyRange.bound(indexPrefix,indexPrefix+'\uffff')
        const entries: ShelfIndex[] = await request(tx.objectStore('revisions').getAll(range))
        return {keys,index:new Map(entries.map(row=>[row.hash,row]))}
      })
      const result: ShelfAsset[] = []
      for (const key of keys) {
        const hash = String(key), entry = index.get(hash)
        if (entry && !hotHashes.has(hash)) {
          const cold = {...entry, preview:new Float32Array(0)}
          checkAssetMetadata(cold)
          result.push(cold)
          continue
        }
        // One legacy preview at a time, never an entire collection. A second
        // connection can finish this migration first; preserve its settings.
        const asset = await transaction(db,['shelf','revisions'],entry?'readonly':'readwrite',async tx=>{
          const row = displayAsset(await request(tx.objectStore('shelf').get(hash)))
          return entry ? {...row,toybox:entry.toybox,visualSketch:entry.visualSketch} : indexAsset(tx,row)
        })
        result.push(hotHashes.has(hash) ? asset :
          {...asset,previewPending:!!asset.preview.length,preview:new Float32Array(0)})
      }
      return result
    },
    async getPreview(hash:string):Promise<Float32Array> {
      if (!sourceHash(hash)) throw Error('Invalid Shelf identity.')
      return transaction(db,['shelf'],'readonly',async tx=>{
        const row: ShelfAsset | undefined = await request(tx.objectStore('shelf').get(hash))
        if (!row || row.hash !== hash) throw Error('Model is not on the Shelf.')
        return displayAsset(row).preview
      })
    },
    // Legacy preview-only contract. Call getShelfIndex() for local metadata.
    async getShelf(): Promise<ShelfAsset[]> {
      const rows: ShelfAsset[] = await transaction(db, ['shelf'], 'readonly',
        tx => request(tx.objectStore('shelf').getAll()))
      return rows.map(displayAsset)
    },
    getAsset,
    // Compatibility for bulk tasks only. Startup should use getShelfIndex().
    async getAssets(): Promise<AssetData[]> {
      const keys = await transaction(db, ['shelf'], 'readonly',
        tx => request(tx.objectStore('shelf').getAllKeys()))
      const assets: AssetData[] = []
      for (const key of keys) {
        const asset = await getAsset(String(key))
        if (asset) assets.push(asset)
      }
      return assets
    },
    async saveScene(scene: SavedScene) {
      const pending = snapshot(scene)
      await transaction(db, ['shelf', 'revisions'], 'readwrite', async tx => {
        const keys = new Set(await request(tx.objectStore('shelf').getAllKeys()))
        const revisions = tx.objectStore('revisions')
        const next = snapshot(pending, keys)
        const current = restore(await request(revisions.get('active')), keys)
        if (current && JSON.stringify(current) === JSON.stringify(next)) return
        // A bad active revision must not overwrite the last good fallback.
        if (current) await request(revisions.put(current, 'recovery'))
        await request(revisions.put(next, 'active'))
      })
    },
    async loadScene(): Promise<SavedScene | null> {
      return transaction(db, ['shelf', 'revisions'], 'readonly', async tx => {
        const keys = new Set(await request(tx.objectStore('shelf').getAllKeys()))
        const revisions = tx.objectStore('revisions')
        const active = await request(revisions.get('active'))
        const current = restore(active, keys)
        if (current) return current
        const backup = await request(revisions.get('recovery'))
        if (active === undefined && backup === undefined) return null
        const recovered = restore(backup, keys)
        if (!recovered) throw new Error('No readable project revision. Local files were not changed.')
        return recovered
      })
    },
  }
}
