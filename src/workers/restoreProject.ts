// Never publish or cache a parsed file until all its assets (including unplaced
// assets) and its complete tile have passed this worker-side preflight.
import type { ManifoldToplevel } from 'manifold-3d'
import type { Request, Reply } from './protocol'
import { parseProject, type ProjectAsset, type TileProject } from '../editor/projectFile'
import { valid, zoneHeight } from '../editor/placement'
import { buildTile, importedMeshes, type MeshData } from '../geometry/buildTile'
import { LIBRARY, type Kind, type PropDefinition, type Prop } from '../geometry/profile'

function validateAsset(api: ManifoldToplevel, {kind, def, item}: ProjectAsset) {
  const reject = (reason: string): never => { throw Error('Cannot restore ' + kind + ': ' + reason) }
  const wall = def.allowedZones[0] === 'TRENCH_WALL'
  if (def.allowedZones.length !== 1 || def.allowRotate90 !== !wall || def.embedDepthMm !== (wall ? .8 : .6))
    reject('inconsistent mounting definition')
  // Use the same indexed solid constructor that propSolid will use, not a
  // repair/merge operation: the saved normalized mesh itself must be reusable.
  const mesh = new api.Mesh({numProp: 3, vertProperties: item.positions, triVerts: item.indices})
  const solid = (() => {
    try { return new api.Manifold(mesh) } catch { return reject('invalid closed solid') }
  })()
  try {
    const volume = solid.volume()
    if (solid.status() !== 'NoError' || !Number.isFinite(volume) || volume <= 0) reject('invalid closed solid')
    const pieces = solid.decompose()
    try { if (pieces.length !== 1) reject('expected one connected solid') }
    finally { for (const piece of pieces) piece.delete() }
    const bounds = solid.boundingBox(), dimensions = [def.width, def.depth, def.height]
    // Production normalization centers XY and grounds Z, with Float32 mesh
    // coordinates but JS-number dimensions. Indexed GLBs can have unused vertices:
    // the importer normalizes the full accessor, then Manifold keeps the solid.
    // The declared footprint must contain, not necessarily equal, real bounds.
    // valid() uses that conservative footprint. The fused build independently
    // rejects a placed part disconnected from its host. Never rescale the mesh.
    // 0.0001 mm covers Float32 rounding at 256 mm.
    for (let i = 0; i < 3; i++) {
      const lo = i === 2 ? 0 : -dimensions[i] / 2, hi = i === 2 ? dimensions[i] : dimensions[i] / 2
      if (!(bounds.min[i] >= lo - .0001 && bounds.max[i] <= hi + .0001))
        reject('mesh bounds do not match the normalized dimensions')
    }
  } finally { solid.delete() }
}

interface Registry { defs: Map<Kind, PropDefinition>; meshes: Map<Kind, MeshData> }
function snapshot(): Registry {
  const defs = new Map<Kind, PropDefinition>()
  for (const k of Object.keys(LIBRARY) as Kind[]) if (k.startsWith('import-')) defs.set(k, LIBRARY[k])
  return {defs, meshes: new Map(importedMeshes)}
}
function replace({defs, meshes}: Registry) {
  for (const k of Object.keys(LIBRARY) as Kind[]) if (k.startsWith('import-')) delete LIBRARY[k]
  for (const [k, d] of defs) LIBRARY[k] = d
  importedMeshes.clear()
  for (const [k, m] of meshes) importedMeshes.set(k, m)
}

type Restored = TileProject & {mesh: MeshData}
export function restoreProject(api: ManifoldToplevel, text: string, publish?: (value: Restored) => undefined) {
  const project = parseProject(text), next: Registry = {defs: new Map(), meshes: new Map()}
  for (const asset of project.assets) {
    validateAsset(api, asset)
    next.defs.set(asset.kind, asset.def); next.meshes.set(asset.kind, asset.item)
  }
  const previous = snapshot()
  // The existing geometry APIs read module registries. Bind staged maps only
  // inside this synchronous worker turn: no other worker request can see
  // them until a successful return. Restore the exact previous references on
  // any throw, including placement, WASM build, or synchronous publication errors.
  try {
    replace(next)
    const {tile} = project, placed: Prop[] = []
    for (const p of tile.props) {
      // Match editor replay in insertion order; do not demand grid alignment
      // or reject a quarter turn solely because the UI hides a rotate button.
      if (Math.abs(p.z - zoneHeight(tile, p.zone)) > .001 ||
          !valid({...tile, props: placed}, p.kind, p))
        throw Error('Cannot restore placement: ' + p.id)
      placed.push(p)
    }
    const mesh = buildTile(api, tile, 'fused', false)
    const result = {...project, mesh}
    publish?.(result)
    return result
  } catch (error) {
    replace(previous)
    throw error
  }
}

// The cache and accepted revision advance only after postMessage has successfully
// cloned the success reply. A clone failure leaves the previous project usable.
export interface WorkerState {
  maxRevision: number
  restoredRevision: number
  last?: {revision: number; mesh: MeshData}
}
export function publishRestore(api: ManifoldToplevel, state: WorkerState,
  m: Extract<Request, {action:'restore'}>, send: (reply: Extract<Reply, {action:'restore'}>) => undefined) {
  if (!Number.isSafeInteger(m.revision) || m.revision <= state.maxRevision ||
      !Number.isSafeInteger(m.requestId) || m.requestId < 0)
    throw Error('Restore requires a fresh revision and a valid request ID.')
  const result = restoreProject(api, m.text, value => send({
    action:'restore', revision:m.revision, requestId:m.requestId, ...value,
  }))
  state.last = {revision:m.revision, mesh:result.mesh}
  state.restoredRevision = state.maxRevision = m.revision
}

// A failed reply channel must not poison the FIFO for every subsequent message.
export function serialWorkerQueue<T>(handle: (message: T) => Promise<void>) {
  let tail = Promise.resolve()
  return (message: T) => {
    const current = tail.then(() => handle(message))
    tail = current.catch(() => {})
    return current
  }
}
