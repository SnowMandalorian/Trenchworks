import { Matrix4 } from 'three'
import type { ManifoldToplevel } from 'manifold-3d'
import { zipSync, strToU8, unzipSync } from 'fflate'
import {
  initialTile,
  LIBRARY,
  BED_MM,
  type Tile,
  type Kind,
  type PropDefinition,
} from '../geometry/profile'
import { buildTile, importedMeshes, Builder } from '../geometry/buildTile'
import { binaryStl, encodeMesh, verifyStl } from '../geometry/binaryStl'
import { hybridZip } from '../geometry/hybrid'
import { valid, zoneHeight } from '../editor/placement'
import { serializeProject, type ProjectAsset } from '../editor/projectFile'
import { mulberry32 } from '../geometry/terrain'
import { bounds, inspect, indexMesh, type Mesh, type V } from './mesh'
import { apply, ground, matrix, solid, transform, type Pose } from './operations'
import type { Classification } from './library'

export interface Instance {
  key: string
  asset?: string
  parent?: string
  pose: Pose
  zone?: 'BERM_TOP' | 'TRENCH_FLOOR'
}
export interface Scene {
  schema: 1
  mode: 'Straight' | '90° Corner' | 'free'
  nodes: Instance[]
  seed: number
}
export const blank = (): Scene => ({ schema: 1, mode: 'Straight', nodes: [], seed: 42 })
export type Part = { key: string; mesh: Mesh }
export function parseScene(text: string): Scene {
  if (text.length > 1024 ** 2) throw Error('Scene too large.')
  const s: Scene = JSON.parse(text)
  if (
    s.schema !== 1 ||
    !['Straight', '90° Corner', 'free'].includes(s.mode) ||
    !Array.isArray(s.nodes) ||
    s.nodes.length > 128 ||
    !Number.isSafeInteger(s.seed)
  )
    throw Error('Unknown scene or more than 128 instances.')
  const ids = new Set<string>()
  for (const node of s.nodes) {
    if (
      typeof node.key !== 'string' ||
      !node.key ||
      ids.has(node.key) ||
      (node.asset !== undefined && typeof node.asset !== 'string') ||
      (node.parent !== undefined && typeof node.parent !== 'string')
    )
      throw Error('Invalid instance.')
    ids.add(node.key)
    if (
      s.mode !== 'free' &&
      (node.parent ||
        !node.asset ||
        !['BERM_TOP', 'TRENCH_FLOOR'].includes(node.zone!) ||
        node.pose.move?.[2])
    )
      throw Error('Use a flat chassis placement or switch to freeform.')
    matrix(node.pose)
  }
  for (const node of s.nodes) world(s, node)
  return s
}
function world(scene: Scene, node: Instance, visited = new Set<string>()): Matrix4 {
  if (visited.has(node.key)) throw Error('Cyclic group.')
  visited.add(node.key)
  const local = matrix(node.pose)
  if (!node.parent) return local
  const parent = scene.nodes.find((n) => n.key === node.parent)
  if (!parent) throw Error('Missing parent.')
  return world(scene, parent, visited).multiply(local)
}
export function snap(value: number, pitch = 0) {
  return pitch ? Math.round(value / pitch) * pitch : value
}
export function arrange(s: Scene, selected: string[], delta: V, pitch = 0): Scene {
  const nodes = s.nodes.map((n) => {
    if (!selected.includes(n.key)) return n
    let p = n.parent
    while (p) {
      if (selected.includes(p)) return n
      p = s.nodes.find((a) => a.key === p)?.parent
    }
    const move = delta.map((d, i) => snap((n.pose.move?.[i] ?? 0) + d, pitch)) as V
    return { ...n, pose: { ...n.pose, move } }
  })
  return { ...s, nodes }
}
export class History<T> {
  private past: T[] = []
  private future: T[] = []
  constructor(public current: T) {}
  set(next: T) {
    this.past.push(this.current)
    if (this.past.length > 80) this.past.shift()
    this.current = next
    this.future = []
  }
  undo() {
    if (this.past.length) {
      this.future.push(this.current)
      this.current = this.past.pop()!
    }
  }
  redo() {
    if (this.future.length) {
      this.past.push(this.current)
      this.current = this.future.pop()!
    }
  }
}
export function resolveParts(s: Scene, assets: Map<string, Mesh>) {
  parseScene(JSON.stringify(s))
  let faces = 0
  return s.nodes.flatMap((node) => {
    if (!node.asset) return []
    const mesh = assets.get(node.asset)
    if (!mesh) throw Error('Missing asset: ' + node.asset)
    if ((faces += mesh.indices.length / 3) > 450000)
      throw Error('Split scene into smaller assemblies (450k preview faces).')
    const m =
      s.mode === 'free'
        ? transform(mesh, world(s, node))
        : ground(transform(mesh, matrix({ ...node.pose, move: [0, 0, 0] })), true)
    return [{ key: node.key, mesh: m }]
  })
}
// Register only for the synchronous lifetime of one production build.
export function withChassis<T>(
  s: Scene,
  parts: Part[],
  fn: (tile: Tile, assets: ProjectAsset[]) => T,
): T {
  if (s.mode === 'free') throw Error('Choose a standard chassis first.')
  const tile: Tile = { ...initialTile, shape: s.mode, props: [], seed: s.seed },
    assets: ProjectAsset[] = []
  const previous = new Map<Kind, [PropDefinition | undefined, Mesh | undefined]>()
  try {
    for (const [i, { key, mesh }] of parts.entries()) {
      const node = s.nodes.find((n) => n.key === key)!,
        zone = node.zone!,
        [x, y] = node.pose.move ?? [0, 0, 0]
      const [width, depth, height] = bounds(mesh).mm,
        kind = ('import-foundry-' + i) as ProjectAsset['kind']
      const def: PropDefinition = {
        label: key,
        allowedZones: [zone],
        width,
        depth,
        height,
        embedDepthMm: 0.6,
        allowRotate90: true,
      }
      const prop = { x, y, z: zoneHeight(tile, zone), zone, kind, id: key, q: 0 }
      const item = {
        ...mesh,
        groups: [{ start: 0, count: mesh.indices.length, finish: 'crate' as const }],
      }
      if (height <= 0.6 || !valid(tile, kind, prop, undefined, def))
        throw Error(key + ' needs a clear seat within its zone, 5 mm inside edges, taller than 0.6 mm.')
      // Reserve a continuous 32 mm corridor along both arms of the L.
      if (
        zone === 'TRENCH_FLOOR' &&
        (Math.abs(y) - depth / 2 < 16 || (s.mode === '90° Corner' && Math.abs(x) - width / 2 < 16))
      )
        throw Error(key + ' obstructs the 32 mm path.')
      previous.set(kind, [LIBRARY[kind], importedMeshes.get(kind)])
      LIBRARY[kind] = def
      importedMeshes.set(kind, item)
      assets.push({ kind, def, item })
      tile.props.push(prop)
    }
    return fn(tile, assets)
  } finally {
    for (const [k, [def, m]] of previous) {
      if (def) LIBRARY[k] = def
      else delete LIBRARY[k]
      if (m) importedMeshes.set(k, m)
      else importedMeshes.delete(k)
    }
  }
}
export function scatter(
  s: Scene,
  assets: Map<string, Mesh>,
  asset: string,
  count: number,
  seed: number,
  range: [number, number] = [1, 1],
) {
  if (
    s.mode === 'free' ||
    count < 1 ||
    count > 24 ||
    !Number.isInteger(count) ||
    range[0] <= 0 ||
    range[0] > range[1]
  )
    throw Error('Choose 1–24 parts and positive scale limits on a chassis.')
  const rng = mulberry32(seed),
    next = structuredClone(s)
  const parts = resolveParts(s, assets)
  withChassis(s, parts, () => {})
  for (let i = 0; i < count * 80 && next.nodes.length < s.nodes.length + count; i++) {
    const scale = range[0] + rng() * (range[1] - range[0])
    const node: Instance = {
      asset,
      key: 'scatter-' + seed + '-' + next.nodes.length,
      zone: 'BERM_TOP',
      pose: {
        move: [snap(rng() * 100 - 50, 1), snap((rng() < 0.5 ? -1 : 1) * (34 + rng() * 16), 1), 0],
        degrees: [0, 0, rng() * 360],
        scale: [scale, scale, scale],
      },
    }
    const candidate = { ...next, nodes: [...next.nodes, node] }
    const [part] = resolveParts({ ...next, nodes: [node] }, assets)
    try {
      withChassis(candidate, [...parts, part], () => {})
    } catch {
      continue
    }
    next.nodes.push(node)
    parts.push(part)
  }
  resolveParts(next, assets)
  return next
}
export function qualify(api: ManifoldToplevel, m: Mesh, mode: 'strict' | 'conventional' | 'detail') {
  const canonical = indexMesh(m.positions, m.indices)
  const report = inspect(canonical, mode === 'detail' ? '0.2mm' : '0.4mm').report
  if (!report.solid || report.shells !== 1)
    throw Error(
      'Export needs one closed positive solid. Separate shells or repair first. ' +
        report.warnings.join(' '),
    )
  if (report.mm.some((n) => n > BED_MM + 0.0001) || Math.abs(report.low[2]) > 0.0001)
    throw Error('Ground the part at Z=0 and fit the 256 mm build volume.')
  const b = new Builder(api)
  try {
    solid(b, canonical)
  } finally {
    b.release()
  }
  const bytes = mode === 'strict' ? binaryStl(canonical) : encodeMesh(canonical)
  let supportFree = true
  try {
    verifyStl(bytes)
  } catch (e) {
    if (!report.steep) throw e
    supportFree = false
  }
  return { bytes, report, supportFree, physical: 'untested' as const }
}
// Normalize ZIP member timestamps as well as their printable payloads.
const archive = (files: Record<string, Uint8Array>) =>
  new Uint8Array(zipSync(files, { level: 1, mtime: new Date(2000, 0, 1) })).buffer
export type Output = { name: string; bytes: ArrayBuffer; notes: string[] }
export function publish(
  api: ManifoldToplevel,
  s: Scene,
  parts: Part[],
  mode: Classification | 'project',
): Output {
  if (mode === 'unqualified') throw Error('Inspection only. Select an export mode.')
  const notes: string[] = []
  const check = (m: Mesh, profile: 'strict' | 'conventional' | 'detail', label: string) => {
    const result = qualify(api, m, profile)
    notes.push(
      label +
        ' · ' +
        result.report.nozzle +
        ' · ' +
        (result.supportFree
          ? 'strict face check passed'
          : result.report.steep + ' steep faces — review supports') +
        ' · physical print untested',
    )
    return result.bytes
  }
  const deliver = (tile?: Tile, assets?: ProjectAsset[]) => {
    if (mode === 'project') {
      if (!tile || !assets) throw Error('Only standard tiles can be opened in the guided editor.')
      return {
        name: 'foundry.trenchworks.json',
        bytes: new TextEncoder().encode(serializeProject({ tile, assets })).buffer,
        notes,
      }
    }
    if (mode === 'hybrid') {
      if (!tile) throw Error('Hybrid requires a chassis.')
      return {
        name: 'foundry-hybrid.zip',
        bytes: archive(unzipSync(new Uint8Array(hybridZip(api, tile, 'foundry')))),
        notes: ['Strict 0.4 mm base and 0.2 mm plate · physical fit untested'],
      }
    }
    if (mode === 'separate') {
      const files: Record<string, Uint8Array> = {}
      if (tile)
        files['base-04.stl'] = new Uint8Array(check(buildTile(api, tile, 'base'), 'strict', 'Base'))
      for (const [i, p] of parts.entries())
        files['part-' + (i + 1) + '.stl'] = new Uint8Array(
          check(ground(p.mesh, true), 'detail', 'Part ' + (i + 1)),
        )
      files['assembly.json'] = strToU8(JSON.stringify({ scene: s, notes }, null, 2))
      return { name: 'foundry-assembly.zip', bytes: archive(files), notes }
    }
    const result = tile
      ? buildTile(api, { ...tile, nozzle: mode === 'detail' ? '0.2mm' : '0.4mm' })
      : parts.length === 1
        ? parts[0].mesh
        : apply(
            api,
            parts[0].mesh,
            { kind: 'union' },
            parts.slice(1).map((p) => p.mesh),
          )
    return { name: 'foundry-' + mode + '.stl', bytes: check(result, mode, 'Fused'), notes }
  }
  if (s.mode === 'free') {
    if (!parts.length) throw Error('Place an asset first.')
    return deliver()
  }
  for (const { mesh } of parts) {
    const r = inspect(mesh).report
    if (!r.solid || r.shells !== 1) throw Error('Extract a single closed component before mounting.')
  }
  return withChassis(s, parts, deliver)
}
