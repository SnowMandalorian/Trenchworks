// Local-only prototype. This module has no network, filesystem, Shelf/scene
// mutation, or provider dependency. The existing native bridge owns grants.
import {sha256} from '@noble/hashes/sha256'
import {bytesToHex} from '@noble/hashes/utils'

type Grant = {readonly id: string}
type InventoryEntry = {
  readonly id: string
  readonly name: string
  readonly relativePath: string
  readonly size: number
}
export type InventoryCandidate = InventoryEntry & {readonly grant: string}
export type InventoryBridge = {
  list(): Promise<readonly Grant[]>
  scan(grant: string): Promise<{items: readonly InventoryEntry[]; complete: boolean; skipped: number}>
  read(grant: string, id: string, offset: number, length: number): Promise<Uint8Array>
}
export type Inventory = {
  readonly candidates: readonly InventoryCandidate[]
  readonly unavailable: readonly string[]
  readonly complete: boolean
  readonly skipped: number
}

/** Inventory is metadata only; entries are native scan tokens, not content IDs. */
export async function scanLocalInventory(
  bridge: Pick<InventoryBridge, 'list' | 'scan'>,
  signal: AbortSignal,
  maxRows = 10_000,
): Promise<Inventory> {
  if (!Number.isSafeInteger(maxRows) || maxRows < 1 || maxRows > 10_000) {
    throw new RangeError('Invalid inventory row budget.')
  }
  signal.throwIfAborted()
  const grants = await bridge.list()
  signal.throwIfAborted()
  const candidates: InventoryCandidate[] = [], unavailable: string[] = []
  let complete = true, skipped = 0
  for (const {id: grant} of grants) {
    if (candidates.length === maxRows) { complete = false; break }
    signal.throwIfAborted()
    try {
      const result = await bridge.scan(grant)
      signal.throwIfAborted()
      const left = maxRows - candidates.length
      for (const {id, name, relativePath, size} of result.items.slice(0, left)) {
        candidates.push(Object.freeze({id, name, relativePath, size, grant}))
      }
      skipped += result.skipped
      if (!result.complete || result.items.length > left) complete = false
    } catch {
      signal.throwIfAborted()
      complete = false
      unavailable.push(grant)
    }
  }
  return Object.freeze({candidates: Object.freeze(candidates), unavailable: Object.freeze(unavailable), complete, skipped})
}

export type LocalThumbnail = {
  readonly bytes: Uint8Array
  readonly width: number
  readonly height: number
}
export type LocalThumbnailReceipt = LocalThumbnail & {
  readonly sha256: string
  readonly stripDigest: string
  readonly renderVersion: string
}

/** Only independent visual observations; no physical or source claims. */
export type LocalResult = {
  readonly questionId: string
  readonly answer: 'yes' | 'no' | 'review'
  readonly score?: number
}
type ResultKey = Pick<LocalThumbnailReceipt, 'sha256' | 'stripDigest' | 'renderVersion'> & {
  readonly questionVersion: string
  readonly modelCode: string
}
const maxChunk = 1_048_576
const maxThumb = 2_097_152
const hexDigest = (bytes: Uint8Array) => bytesToHex(sha256(bytes))
function version(value: string) {
  if (!/^[a-zA-Z0-9._-]{1,80}$/.test(value)) throw new Error('Invalid cache version.')
  return value
}
function digest(value: string) {
  if (!/^[a-f0-9]{64}$/.test(value)) throw new Error('Invalid content digest.')
  return value
}
const thumbKey = (hash: string, recipe: string) => JSON.stringify([digest(hash), version(recipe)])
const resultKey = (key: ResultKey) =>
  JSON.stringify([digest(key.sha256), version(key.renderVersion), digest(key.stripDigest),
    version(key.questionVersion), version(key.modelCode)])
const copyThumbnail = (thumb: LocalThumbnailReceipt): LocalThumbnailReceipt =>
  ({...thumb, bytes: thumb.bytes.slice()})

class BoundedCache<T> {
  private readonly entries = new Map<string, {value: T; bytes: number}>()
  private used = 0
  constructor(private readonly budget: number, private readonly maxEntries: number) {}
  get(key: string) {
    const hit = this.entries.get(key)
    if (!hit) return
    this.entries.delete(key)
    this.entries.set(key, hit)
    return hit.value
  }
  put(key: string, value: T, bytes: number) {
    if (bytes > this.budget) return
    const old = this.entries.get(key)
    if (old) { this.used -= old.bytes; this.entries.delete(key) }
    while (this.used + bytes > this.budget || this.entries.size >= this.maxEntries) {
      const oldest = this.entries.keys().next().value
      if (oldest === undefined) break
      this.used -= this.entries.get(oldest)!.bytes
      this.entries.delete(oldest)
    }
    this.entries.set(key, {value, bytes})
    this.used += bytes
  }
}

type LocalCategorizerOptions = {
  // The caller supplies the current scan generation + row presence check.
  // The native bridge independently enforces path, permission and revision.
  readonly isCurrent: (row: InventoryCandidate) => boolean
  readonly maxSourceBytes?: number
  readonly thumbnailBudgetBytes?: number
  readonly resultBudgetBytes?: number
  readonly maxCacheEntries?: number
}
function budget(number: number, ceiling: number) {
  if (!Number.isSafeInteger(number) || number < 1 || number > ceiling) {
    throw new RangeError('Invalid categorizer cache or read budget.')
  }
  return number
}

/** Keep a single selected read/render active; never queue the inventory. */
export function createLocalCategorizer(bridge: Pick<InventoryBridge, 'read'>, options: LocalCategorizerOptions) {
  const maxSource = budget(options.maxSourceBytes ?? 32 * maxChunk, 256 * maxChunk)
  const maxEntries = budget(options.maxCacheEntries ?? 128, 1_024)
  const thumbnails = new BoundedCache<LocalThumbnailReceipt>(
    budget(options.thumbnailBudgetBytes ?? 16 * maxChunk, 64 * maxChunk), maxEntries)
  const results = new BoundedCache<readonly LocalResult[]>(
    budget(options.resultBudgetBytes ?? 256 * 1_024, 4 * maxChunk), maxEntries)
  let busy = false
  async function inspect(
    row: InventoryCandidate,
    renderVersion: string,
    // Renderer receives bytes only: never paths, filenames or native tokens.
    render: (source: Uint8Array, signal: AbortSignal) => Promise<LocalThumbnail>,
    signal: AbortSignal,
  ): Promise<LocalThumbnailReceipt> {
    const current = () => {
      signal.throwIfAborted()
      if (!options.isCurrent(row)) throw new Error('Source is no longer available. Scan again.')
    }
    version(renderVersion)
    current()
    if (busy) throw new Error('Finish the current sample first.')
    if (!Number.isSafeInteger(row.size) || row.size < 1 || row.size > maxSource) {
      throw new RangeError('Source exceeds the local sampling byte budget.')
    }
    busy = true
    try {
      const source = new Uint8Array(row.size)
      const hash = sha256.create()
      for (let offset = 0; offset < source.length; offset += maxChunk) {
        current()
        const length = Math.min(maxChunk, source.length - offset)
        const chunk = await bridge.read(row.grant, row.id, offset, length)
        current()
        if (chunk.length !== length) throw new Error('Incomplete source read. Scan again.')
        source.set(chunk, offset)
        hash.update(chunk)
      }
      const content = bytesToHex(hash.digest()), key = thumbKey(content, renderVersion)
      const cached = thumbnails.get(key)
      if (cached) return copyThumbnail(cached)
      const strip = await render(source, signal)
      current()
      if (!strip.bytes.length || strip.bytes.length > maxThumb ||
          !Number.isSafeInteger(strip.width) || !Number.isSafeInteger(strip.height) ||
          strip.width < 1 || strip.width > 4_096 || strip.height < 1 || strip.height > 4_096) {
        throw new Error('Thumbnail exceeds the local render budget.')
      }
      const bytes = strip.bytes.slice()
      const receipt = {bytes, width: strip.width, height: strip.height, sha256: content,
        stripDigest: hexDigest(bytes), renderVersion}
      thumbnails.put(key, receipt, strip.bytes.length)
      return copyThumbnail(receipt)
    } finally { busy = false }
  }
  function rememberResult(key: ResultKey, observations: readonly LocalResult[]) {
    if (observations.length > 1_000) throw new Error('Too many sample observations.')
    const seen = new Set<string>()
    const clean = observations.map(({questionId, answer, score}) => {
      version(questionId)
      if (seen.has(questionId) || !['yes', 'no', 'review'].includes(answer) ||
          (score !== undefined && (!Number.isFinite(score) || score < 0 || score > 1))) {
        throw new Error('Invalid sample observation.')
      }
      seen.add(questionId)
      // Explicit fields keep unrelated data out of the result.
      return {questionId, answer, ...(score === undefined ? {} : {score})}
    })
    const id = resultKey(key)
    results.put(id, clean, new TextEncoder().encode(JSON.stringify([id, clean])).length)
  }
  function getResult(key: ResultKey) {
    return results.get(resultKey(key))?.map(observation => ({...observation}))
  }
  return {inspect, rememberResult, getResult}
}
