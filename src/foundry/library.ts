import { decode, digest, inspect, MAX_BYTES, type Mesh, type Report } from './mesh'
export type Classification = 'unqualified' | 'strict' | 'conventional' | 'detail' | 'separate' | 'hybrid'
export interface Listing {
  title: string
  category: string
  sourceUrl?: string
  creator?: string | null
  listingId?: string
  tags: string[]
  thumbnail?: string
  collections: string[]
  favorite: boolean
  classification: Classification
}
export interface Asset extends Listing {
  id: string
  file: string
  hash: string
  size: number
  report: Report
  parents: string[]
  recipe?: string
}
export interface Entry {
  asset: Asset
  blob: Blob
}
export function listing(seed: {
  id: string
  title: string
  sourceUrl: string
  category: string
  creator?: string | null
}): Partial<Listing> {
  return {
    listingId: seed.id,
    title: seed.title,
    category: seed.category,
    sourceUrl: seed.sourceUrl,
    creator: seed.creator,
  }
}
export async function ingest(
  file: string,
  blob: Blob,
  info: Partial<Listing> = {},
  parents: string[] = [],
  recipe?: string,
) {
  if (blob.size > MAX_BYTES) throw Error('File exceeds 24 MiB.')
  const data = await blob.arrayBuffer(),
    hash = await digest(data),
    mesh = await decode(file, data)
  const id = recipe
    ? 'edit-' + (await digest(new TextEncoder().encode(JSON.stringify([hash, parents, recipe])).buffer))
    : 'sha256-' + hash
  const asset: Asset = {
    title: file,
    category: 'scenery',
    tags: [],
    collections: [],
    favorite: false,
    classification: 'unqualified',
    ...info,
    id,
    hash,
    file,
    size: blob.size,
    report: inspect(mesh).report,
    parents,
    recipe,
  }
  return { asset, blob, mesh }
}
export class Search {
  private terms = new Map<string, string>()
  constructor(rows: Asset[]) {
    for (const a of rows)
      this.terms.set(
        a.id,
        [
          a.title,
          a.category,
          a.creator,
          a.file,
          a.listingId,
          ...a.tags,
          ...a.collections,
          a.classification,
        ]
          .join(' ')
          .toLowerCase(),
      )
  }
  find(query: string) {
    const words = query.trim().toLowerCase().split(/\s+/)
    return new Set(
      [...this.terms].filter(([, line]) => words.every((w) => line.includes(w))).map(([id]) => id),
    )
  }
}
export class MeshCache {
  private entries = new Map<string, Mesh>()
  bytes = 0
  constructor(readonly limit = 32 * 1024 ** 2) {}
  get(id: string) {
    const m = this.entries.get(id)
    if (m) {
      this.entries.delete(id)
      this.entries.set(id, m)
    }
    return m
  }
  put(id: string, m: Mesh) {
    const size = (mesh: Mesh) => mesh.positions.byteLength + mesh.indices.byteLength
    if (this.entries.has(id)) return
    this.entries.set(id, m)
    this.bytes += size(m)
    while (this.bytes > this.limit) {
      const [key, old] = this.entries.entries().next().value!
      this.entries.delete(key)
      this.bytes -= size(old)
    }
  }
}
const request = <T>(r: IDBRequest<T>) =>
  new Promise<T>((ok, fail) => {
    r.onsuccess = () => ok(r.result)
    r.onerror = () => fail(r.error)
  })
const done = (tx: IDBTransaction) =>
  new Promise<void>((ok, fail) => {
    tx.oncomplete = () => ok()
    tx.onabort = () => fail(tx.error ?? Error('Library transaction aborted.'))
  })
export async function openLibrary(name = 'Trenchworks-Foundry-v1') {
  const r = indexedDB.open(name, 1)
  r.onupgradeneeded = () => {
    for (const store of ['assets', 'files', 'scenes']) r.result.createObjectStore(store)
  }
  const db = await request(r)
  db.onversionchange = () => db.close()
  return new Library(db)
}
export class Library {
  constructor(readonly db: IDBDatabase) {}
  list(): Promise<Asset[]> {
    return request(this.db.transaction('assets').objectStore('assets').getAll())
  }
  lookup(id: string): Promise<Asset | undefined> {
    return request(this.db.transaction('assets').objectStore('assets').get(id))
  }
  async file(a: Asset) {
    const blob: Blob = await request(this.db.transaction('files').objectStore('files').get(a.hash))
    if (!blob || blob.size !== a.size || (await digest(await blob.arrayBuffer())) !== a.hash)
      throw Error('Missing or corrupt asset: ' + a.title)
    return blob
  }
  async add(entries: Entry[], scene?: { key: string; text: string }) {
    const tx = this.db.transaction(['assets', 'files', 'scenes'], 'readwrite'),
      files = tx.objectStore('files'),
      assets = tx.objectStore('assets')
    for (const { asset, blob } of entries) {
      files.put(blob, asset.hash)
      const r = assets.getKey(asset.id)
      r.onsuccess = () => {
        if (r.result === undefined) assets.add(asset, asset.id)
      }
    }
    if (scene) tx.objectStore('scenes').put(scene.text, scene.key)
    return done(tx)
  }
  async update(a: Asset, info: Partial<Listing>) {
    const tx = this.db.transaction('assets', 'readwrite')
    tx.objectStore('assets').put({ ...a, ...info }, a.id)
    return done(tx)
  }
  scene(key: string): Promise<string | undefined> {
    return request(this.db.transaction('scenes').objectStore('scenes').get(key))
  }
}
// Framed, uncompressed catalog. No paths are ever written to a filesystem.
const HEADER = 8 * 1024 ** 2
export async function pack(lib: Library, rows: Asset[], scene?: string) {
  const header = new TextEncoder().encode(JSON.stringify({ format: 'iron-foundry/1', rows, scene }))
  if (header.length > HEADER || rows.length > 5000)
    throw Error('Split library into smaller collections.')
  const size = new Uint8Array(4)
  new DataView(size.buffer).setUint32(0, header.length, true)
  const parts: BlobPart[] = [size, header]
  for (const a of rows) parts.push(await lib.file(a))
  return new Blob(parts)
}
export async function unpack(blob: Blob, progress: (s: string) => void = () => {}) {
  const n = new DataView(await blob.slice(0, 4).arrayBuffer()).getUint32(0, true)
  if (!n || n > HEADER) throw Error('Invalid catalog size.')
  const { format, rows, scene } = JSON.parse(await blob.slice(4, n + 4).text())
  if (
    format !== 'iron-foundry/1' ||
    !Array.isArray(rows) ||
    rows.length > 5000 ||
    (scene !== undefined && typeof scene !== 'string')
  )
    throw Error('Invalid catalog.')
  let offset = 4 + n
  const entries: Entry[] = [],
    ids = new Set<string>()
  for (const row of rows) {
    const {
      size,
      file,
      title,
      category,
      tags,
      collections,
      sourceUrl,
      creator,
      listingId,
      thumbnail,
      favorite,
      classification,
      parents,
      recipe,
    } = row
    const strings = (v: unknown) => Array.isArray(v) && v.every((x) => typeof x === 'string')
    if (
      !Number.isInteger(size) ||
      size < 1 ||
      size > MAX_BYTES ||
      ![file, title, category].every((s) => typeof s === 'string') ||
      ![sourceUrl, creator, listingId, thumbnail, recipe].every(
        (s) => s == null || typeof s === 'string',
      ) ||
      typeof favorite !== 'boolean' ||
      !strings(tags) ||
      !strings(collections) ||
      !strings(parents) ||
      !['unqualified', 'strict', 'conventional', 'detail', 'separate', 'hybrid'].includes(classification)
    )
      throw Error('Invalid asset record.')
    progress('Checking ' + file)
    const part = blob.slice(offset, offset + size)
    offset += size
    const { asset } = await ingest(
      file,
      part,
      {
        title,
        category,
        tags,
        collections,
        sourceUrl,
        creator,
        listingId,
        thumbnail,
        favorite,
        classification,
      },
      parents,
      recipe,
    )
    if (asset.hash !== row.hash || asset.id !== row.id || ids.has(asset.id))
      throw Error('Duplicate ID or checksum mismatch: ' + file)
    ids.add(asset.id)
    entries.push({ asset, blob: part })
  }
  if (offset !== blob.size) throw Error('Incorrect archive length.')
  return { entries, scene: scene as string | undefined }
}
