import {test} from 'node:test'
import assert from 'node:assert/strict'
import Module from 'manifold-3d'
import {importProp} from '../src/geometry/importProp'
import {LIBRARY, initialTile, type Tile} from '../src/geometry/profile'
import {buildTile, importedMeshes} from '../src/geometry/buildTile'
import {binaryStl} from '../src/geometry/binaryStl'
import {serializeProject, type ProjectAsset} from '../src/editor/projectFile'
import {restoreProject, publishRestore, serialWorkerQueue, type WorkerState} from '../src/workers/restoreProject'

const api = await Module()
api.setup()
async function addCube(name: string): Promise<ProjectAsset> {
  const s = api.Manifold.cube([3,4,5])
  try {
    const m = s.getMesh(), stl = binaryStl({positions:m.vertProperties, indices:m.triVerts, groups:[]})
    const a = await importProp(api, stl, {name, zone:'TRENCH_FLOOR', sizeMm:5, face:'-Z'})
    return {...a, kind:a.kind as ProjectAsset['kind']}
  } finally {s.delete()}
}
function forget(a: ProjectAsset) { delete LIBRARY[a.kind]; importedMeshes.delete(a.kind) }
function tileWith(a: ProjectAsset): Tile {
  return {...structuredClone(initialTile), props:[{id:'placed', kind:a.kind, zone:'TRENCH_FLOOR', x:1.25,y:0,z:4,q:1}]}
}
test('fully validates staged project, rolls back both registries on failures, then replaces all custom assets', async () => {
  const old = await addCube('previous.stl'), kept = await addCube('tile.stl'), spare = await addCube('spare.stl')
  forget(kept); forget(spare)
  const oldTile = tileWith(old), tile = tileWith(kept), oldBytes = binaryStl(buildTile(api, oldTile))
  const priorDefs = Object.entries(LIBRARY), priorMeshes = [...importedMeshes]
  const checkOld = () => {
    assert.deepEqual(Object.keys(LIBRARY), priorDefs.map(([k])=>k))
    for(const [k,d] of priorDefs) assert.equal(LIBRARY[k as ProjectAsset['kind']], d)
    assert.deepEqual([...importedMeshes.keys()], priorMeshes.map(([k])=>k))
    for(const [k,m] of priorMeshes) assert.equal(importedMeshes.get(k), m)
    assert.deepEqual(binaryStl(buildTile(api, oldTile)), oldBytes)
  }
  try {
    const mismatch = structuredClone(spare)
    mismatch.def.width -= 1
    const unprintable = structuredClone(spare)
    unprintable.item.indices = unprintable.item.indices.slice(3)
    unprintable.item.groups = [{start:0,count:unprintable.item.indices.length,finish:'crate'}]
    const split = structuredClone(spare), m = split.item, n = m.positions.length / 3
    m.positions = Float32Array.from([...m.positions, ...m.positions.map((x,i)=>i%3===0?x+8:x)])
    m.indices = Uint32Array.from([...m.indices,...m.indices.map(i=>i+n)])
    m.groups = [{start:0,count:m.indices.length,finish:'crate'}]
    for(const [bad, reason] of [[mismatch,/bounds/],[unprintable,/solid/],[split,/connected/]] as const) {
      assert.throws(()=>restoreProject(api, serializeProject({tile,assets:[kept,bad]})), reason)
      checkOld()
    }
    const anchored = tile.props[0]
    for(const bad of [{...anchored,zone:'BERM_TOP' as const,z:40},{...anchored,z:40},{...anchored,x:100}]) {
      assert.throws(()=>restoreProject(api,serializeProject({tile:{...tile,props:[bad]},assets:[kept,spare]})), /placement/)
      checkOld()
    }
    // Failure inside the production build (after registry binding) must also roll back.
    const faulty = Object.create(api) as typeof api
    faulty.Manifold = new Proxy(api.Manifold, {get(target,key,receiver) {
      if(key === 'cube') return () => { throw Error('simulated tile build failure') }
      return Reflect.get(target,key,receiver)
    }})
    assert.throws(()=>restoreProject(faulty,serializeProject({tile,assets:[kept,spare]})), /simulated tile build failure/)
    checkOld()
    const previousCache = {revision:7,mesh:buildTile(api,oldTile)}
    const state: WorkerState = {last:previousCache, restoredRevision:7, maxRevision:7}
    const request = {action:'restore' as const, revision:8, requestId:52, text:serializeProject({tile,assets:[kept,spare]})}
    assert.throws(()=>publishRestore(api,state,{...request,revision:7},()=>assert.fail()), /fresh revision/)
    assert.throws(()=>publishRestore(api,state,request,reply=>{
      assert.equal(reply.revision,8); assert.equal(reply.requestId,52)
      throw Error('could not publish reply')
    }), /could not publish reply/)
    assert.equal(state.maxRevision,7); assert.equal(state.restoredRevision,7)
    assert.equal(state.last,previousCache)
    assert.deepEqual(binaryStl(state.last!.mesh),oldBytes)
    checkOld()
    let result!: ReturnType<typeof restoreProject>
    publishRestore(api,state,request,reply=>{ result=reply })
    assert.equal(state.maxRevision,8); assert.equal(state.restoredRevision,8)
    assert.equal(state.last?.mesh,result.mesh)
    assert.deepEqual(result.tile,tile)
    assert.deepEqual(result.assets,[kept,spare])
    assert.equal(importedMeshes.has(old.kind), false)
    assert.equal(Object.hasOwn(LIBRARY,old.kind),false)
    for(const a of result.assets) {
      assert.equal(LIBRARY[a.kind],a.def)
      assert.equal(importedMeshes.get(a.kind),a.item)
    }
    assert.deepEqual(binaryStl(result.mesh), binaryStl(buildTile(api,tile)))
    assert.deepEqual(binaryStl(result.mesh), oldBytes)
    restoreProject(api,serializeProject({tile:initialTile,assets:[]}))
    assert.equal(importedMeshes.size,0)
  } finally {for(const a of [old,kept,spare]) forget(a)}
})

test('worker FIFO waits for an asynchronous operation, then recovers after a failed send', async () => {
  const trace: string[] = []
  let resume!: () => void
  const gate = new Promise<void>(resolve => {resume = resolve})
  const enqueue = serialWorkerQueue(async (message:string) => {
    trace.push('start '+message)
    if (message === 'import') await gate
    if (message === 'restore') throw Error('reply channel unavailable')
    trace.push('end '+message)
  })
  const imported=enqueue('import'), restored=enqueue('restore'), exported=enqueue('export')
  const failure=assert.rejects(restored,/reply channel/)
  await Promise.resolve()
  assert.deepEqual(trace,['start import']); resume()
  await Promise.all([imported,failure,exported])
  assert.deepEqual(trace,['start import','end import','start restore','start export','end export'])
})

test('indexed GLB with an unused vertex: preserve its conservative envelope and exact printable solid', async () => {
  // Real GLB: an indexed cube plus one position outside it that no triangle uses.
  const solid = api.Manifold.cube([3,4,5])
  try {
    const cube=solid.getMesh(), xyz=Float32Array.from([...cube.vertProperties,10,0,0]), ix=cube.triVerts
    const data=new Uint8Array(xyz.byteLength+ix.byteLength)
    data.set(new Uint8Array(xyz.buffer)); data.set(new Uint8Array(ix.buffer,ix.byteOffset,ix.byteLength),xyz.byteLength)
    const doc={asset:{version:'2.0'}, scene:0, scenes:[{nodes:[0]}], nodes:[{mesh:0}],
      meshes:[{primitives:[{attributes:{POSITION:0},indices:1}]}], buffers:[{byteLength:data.length}],
      bufferViews:[{buffer:0,byteOffset:0,byteLength:xyz.byteLength},{buffer:0,byteOffset:xyz.byteLength,byteLength:ix.byteLength}],
      accessors:[{bufferView:0,count:xyz.length/3,type:'VEC3',componentType:5126,min:[0,0,0],max:[10,4,5]},
        {bufferView:1,count:ix.length,type:'SCALAR',componentType:5125}]}
    const json=new TextEncoder().encode(JSON.stringify(doc)), padded=Math.ceil(json.length/4)*4
    const bytes=new Uint8Array(28+padded+data.length), view=new DataView(bytes.buffer)
    for (const [offset,v] of [[0,0x46546c67],[4,2],[8,bytes.length],[12,padded],[16,0x4e4f534a],
      [20+padded,data.length],[24+padded,0x004e4942]]) view.setUint32(offset,v,true)
    bytes.fill(32,20,20+padded); bytes.set(json,20); bytes.set(data,28+padded)
    const a=await importProp(api,bytes.buffer,{name:'indexed.glb',zone:'TRENCH_FLOOR',sizeMm:10,face:'-Z'})
    const saved={...a,kind:a.kind as ProjectAsset['kind']}, tile=tileWith(saved)
    try {
      const xs=saved.item.positions.filter((_,i)=>i%3===0)
      assert.equal(saved.def.width,10); assert.equal(Math.max(...xs)-Math.min(...xs),3)
      const fused=binaryStl(buildTile(api,tile)), text=serializeProject({tile,assets:[saved]})
      forget(saved)
      const restored=restoreProject(api,text)
      assert.deepEqual(restored.assets,[saved])
      assert.deepEqual(binaryStl(restored.mesh),fused)
      const tooSmall=structuredClone(saved); tooSmall.def.width=2
      assert.throws(()=>restoreProject(api,serializeProject({tile,assets:[tooSmall]})),/bounds/)
    } finally {forget(saved)}
  } finally {solid.delete()}
})
