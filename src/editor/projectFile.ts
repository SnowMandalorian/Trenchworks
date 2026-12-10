// Offline v1: editable inputs only, never a generated tile or an executable import.
// Mesh streams are base64 of little-endian 32-bit words (independent of host byte order).
import { SHAPES, type Tile, type PropDefinition, type Zone, type Kind } from '../geometry/profile'
import type { MeshData } from '../geometry/buildTile'

export interface ProjectAsset { kind: `import-${string}`; def: PropDefinition; item: MeshData }
export interface TileProject { tile: Tile; assets: ProjectAsset[] }
export const PROJECT_FILE_VERSION = 1
// A caller reading a File can check file.size before requesting its contents.
export const MAX_PROJECT_BYTES = 32 * 1024 * 1024
const MAX_WORDS = 5_000_000
const zones = ['BERM_TOP', 'TRENCH_FLOOR', 'TRENCH_WALL', 'FIRING_STEP'] as const
const builtins = ['sandbags', 'boards', 'ladder', 'crates', 'picket']
const finishes = ['earth', 'wood', 'canvas', 'metal', 'crate', 'concrete'] as const
function fail(field: string): never { throw Error('Invalid Trenchworks project: ' + field) }
function record(v: unknown, field: string): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) fail(field)
  return v as Record<string, unknown>
}
function list(v: unknown, max: number, field: string): unknown[] {
  if (!Array.isArray(v) || v.length > max) fail(field)
  return v
}
function str(v: unknown, field: string, max = 256): string {
  if (typeof v !== 'string' || !v.length || v.length > max || /[\x00-\x1f]/.test(v)) fail(field)
  return v
}
function choice<T extends string>(v: unknown, values: readonly T[], field: string): T {
  if (!values.includes(v as T)) fail(field)
  return v as T
}
function num(v: unknown, lo: number, hi: number, field: string, integer = false): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi || (integer && !Number.isInteger(v))) fail(field)
  return v
}
function bool(v: unknown, field: string): boolean { return typeof v === 'boolean' ? v : fail(field) }
function assetId(v: unknown): ProjectAsset['kind'] {
  const s = str(v, 'asset id')
  if (!/^import-[a-zA-Z0-9_-]+$/.test(s)) fail('asset id')
  return s as ProjectAsset['kind']
}
function definition(v: unknown): PropDefinition {
  const d = record(v, 'asset definition')
  const allowedZones = Array.from(list(d.allowedZones, zones.length, 'allowed zones'), z => choice(z, zones, 'zone'))
  if (!allowedZones.length || new Set(allowedZones).size !== allowedZones.length) fail('allowed zones')
  const dim = (k: string) => num(d[k], Number.MIN_VALUE, 256.0001, k)
  // A display label is a filename stem, not an identifier. Even '.stl' and names
  // containing newlines are importable. Keep their text verbatim; bound storage only.
  if (typeof d.label !== 'string' || d.label.length > 1024) fail('label')
  return { label: d.label, allowedZones, width: dim('width'), depth: dim('depth'),
    height: dim('height'), embedDepthMm: num(d.embedDepthMm, Number.MIN_VALUE, 1, 'embed depth'),
    allowRotate90: bool(d.allowRotate90, 'allow rotation') }
}
function editable(v: unknown, assets: Set<string>): Tile {
  const t = record(v, 'tile'), ids = new Set<string>()
  const props = Array.from(list(t.props, 1024, 'placed props'), p => {
    const a = record(p, 'placed prop'), id = str(a.id, 'prop id'), kind = str(a.kind, 'prop kind')
    if (ids.has(id)) fail('duplicate prop id')
    if (!builtins.includes(kind) && !assets.has(kind)) fail('missing asset for prop ' + id)
    ids.add(id)
    return { id, kind: kind as Kind, zone: choice<Zone>(a.zone, zones, 'zone'),
      x: num(a.x, -256, 256, 'x'), y: num(a.y, -256, 256, 'y'), z: num(a.z, -256, 256, 'z'),
      q: num(a.q, 0, 3, 'prop rotation', true) }
  })
  const tile: Tile = { shape: choice(t.shape, SHAPES, 'shape'), size: num(t.size, 110, 160, 'tile size'),
    width: num(t.width, 48, 70, 'trench width'), height: num(t.height, 24, 48, 'wall height'),
    turn: num(t.turn, 0, 3, 'tile rotation', true), boards: bool(t.boards, 'boards'),
    step: bool(t.step, 'step'), sockets: bool(t.sockets, 'sockets'), props }
  if (t.seed !== undefined) tile.seed = num(t.seed, 0, 0xffffffff, 'seed', true)
  if (t.wear !== undefined) tile.wear = num(t.wear, 0, 1, 'wear')
  if (t.theme !== undefined) tile.theme = choice(t.theme, ['Mud & earth','Shell-cratered earth'] as const, 'theme')
  if (t.wallStyle !== undefined) tile.wallStyle = choice(t.wallStyle, ['Timber revetment','Corrugated iron','Weathered concrete'] as const, 'wall style')
  if (t.nozzle !== undefined) tile.nozzle = choice(t.nozzle, ['0.4mm','0.2mm'] as const, 'nozzle')
  return tile
}

type WordArray = Float32Array | Uint32Array
function encode(words: WordArray): string {
  const bytes = new Uint8Array(words.length * 4), view = new DataView(bytes.buffer)
  for (let i = 0; i < words.length; i++) {
    if (words instanceof Float32Array) view.setFloat32(i * 4, words[i], true)
    else view.setUint32(i * 4, words[i], true)
  }
  let binary = ''
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(binary)
}
function stream(v: unknown, positions: boolean, disk: boolean, budget: { words: number }): WordArray {
  // Three words per XYZ vertex or triangle, so the encoded bytes never require padding.
  const max = positions ? 1_620_000 : 540_000
  const n = disk && typeof v === 'string' ? v.length * 3 / 16
    : !disk && v instanceof (positions ? Float32Array : Uint32Array) ? v.length : NaN
  if (!Number.isInteger(n) || n < 3 || n % 3 || n > max || (budget.words += n) > MAX_WORDS) fail('mesh stream size')
  if (!disk) return v as WordArray
  const s = v as string
  if (/[^A-Za-z0-9+/]/.test(s)) fail('mesh base64')
  const raw = atob(s), bytes = Uint8Array.from(raw, c => c.charCodeAt(0)), view = new DataView(bytes.buffer)
  const out = positions ? new Float32Array(n) : new Uint32Array(n)
  for (let i = 0; i < n; i++) out[i] = positions ? view.getFloat32(i * 4, true) : view.getUint32(i * 4, true)
  return out
}
function asset(v: unknown, disk: boolean, budget: { words: number; groups: number }, ids: Set<string>): ProjectAsset {
  const a = record(v, 'asset'), kind = assetId(a.kind)
  if (ids.has(kind)) fail('duplicate asset id')
  ids.add(kind)
  const def = definition(a.def), m = record(a.item, 'mesh')
  const positions = stream(m.positions, true, disk, budget) as Float32Array
  const indices = stream(m.indices, false, disk, budget) as Uint32Array
  for (const p of positions) num(p, -256.001, 256.001, 'normalized mesh coordinate')
  for (const i of indices) if (i >= positions.length / 3) fail('mesh index')
  let offset = 0
  const ranges = list(m.groups, 16_384, 'mesh groups')
  if ((budget.groups += ranges.length) > 16_384) fail('too many mesh groups')
  const groups = Array.from(ranges, value => {
    const g = record(value, 'mesh group'), start = num(g.start, offset, offset, 'group offset')
    const count = num(g.count, 0, indices.length - start, 'group count', true)
    if (count % 3) fail('group triangle boundary')
    offset += count
    return { start, count, finish: choice(g.finish, finishes, 'finish'),
      ...(Object.hasOwn(g, 'owner') ? {owner: g.owner === (disk ? null : undefined)
        ? undefined : str(g.owner, 'group owner')} : {}) }
  })
  if (offset !== indices.length) fail('incomplete mesh groups')
  return {kind, def, item: {positions, indices, groups}}
}

function project(value: unknown, disk: boolean): TileProject {
  const p = record(value, 'document'), ids = new Set<string>(), budget = {words: 0, groups: 0}
  const assets = Array.from(list(p.assets, 128, 'assets'), a => asset(a, disk, budget, ids))
  return {tile: editable(p.tile, ids), assets}
}
function checkSize(text: string) {
  if (typeof text !== 'string' || text.length > MAX_PROJECT_BYTES ||
    new TextEncoder().encode(text).length > MAX_PROJECT_BYTES) fail('file exceeds size limit')
}
export function serializeProject(input: TileProject): string {
  const {tile, assets} = project(input, false)
  const text = JSON.stringify({format: 'Trenchworks', version: PROJECT_FILE_VERSION, tile,
    assets: assets.map(({kind, def, item}) => ({kind, def, item: {positions: encode(item.positions),
      indices: encode(item.indices),
      // extract() can explicitly provide owner: undefined; JSON null preserves that
      // distinction from an omitted owner, without treating null as a runtime ID.
      groups: item.groups.map(g => Object.hasOwn(g, 'owner') ? {...g, owner: g.owner ?? null} : g)}}))})
  checkSize(text)
  return text
}
// Success establishes structural validity only. Before publishing any restored registry
// or editable state, the worker must verify every mesh is watertight, positive-volume
// and a single connected solid. A parsed project is not approval to build or export.
export function parseProject(text: string): TileProject {
  checkSize(text)
  const p = record(JSON.parse(text), 'document')
  if (p.format !== 'Trenchworks' || p.version !== PROJECT_FILE_VERSION) fail('unknown format or version')
  return project(p, true)
}
