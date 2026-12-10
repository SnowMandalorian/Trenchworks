import type { Manifold, ManifoldToplevel, Vec2, Vec3 } from 'manifold-3d'
import {axis,gridSolid,TileTerrainField,smooth,distanceToRect} from './terrain'
import {wallPanel} from './walls'
import {CHAMFER_MM,HYBRID_LOCATOR_DEPTH_MM,HYBRID_LOCATOR_CLEARANCE_MM,NOZZLE_SPECS,type NozzleProfile} from './profile'
import { layout, footprint,type Rect } from '../editor/placement'
import {
  FLOOR_MM as B,
  EDGE_KEEP_OUT_MM as K,
  MAGNET_SOCKET_DIAMETER_MM,
  MAGNET_SOCKET_DEPTH_MM,
  MAGNET_CENTER_HEIGHT_MM,
  MAGNET_EDGE_OFFSET_MM,
  STEP_HEIGHT_MM,
  LIBRARY,
  type Kind,
  type Tile,
} from './profile'

export type Finish = 'earth' | 'wood' | 'canvas' | 'metal' | 'crate' | 'concrete'
export interface MeshData {
  positions: Float32Array
  indices: Uint32Array
  groups: { start: number; count: number; finish: Finish; owner?: string }[]
}
type Label = { finish: Finish; owner?: string }

// One scope per operation. Every intermediate WASM handle is released, including on failure.
export class Builder {
  handles: Manifold[] = []
  labels = new Map<number, Label>()
  constructor(readonly api: ManifoldToplevel) {}
  keep(s: Manifold) {
    this.handles.push(s)
    return s
  }
  box(x: number, y: number, z: number, w: number, d: number, h: number) {
    return this.keep(
      this.keep(this.api.Manifold.cube([w, d, h])).translate([x, y, z]),
    )
  }
  prism(poly: Vec2[], height: number) {
    return this.keep(this.api.Manifold.extrude(poly, height))
  }
  union(parts: Manifold[]) {
    return this.keep(this.api.Manifold.union(parts))
  }
  cut(shape: Manifold, tools: Manifold[]) {
    return tools.length
      ? this.keep(this.api.Manifold.difference([shape, ...tools]))
      : shape
  }
  mark(s: Manifold, finish: Finish, owner?: string) {
    const m = this.keep(s.asOriginal())
    this.labels.set(m.originalID(), { finish, owner })
    return m
  }
  move(s: Manifold, p: Vec3) {
    return this.keep(s.translate(p))
  }
  rot(s: Manifold, v: Vec3) {
    return this.keep(s.rotate(v))
  }
  release() {
    for (const s of this.handles.reverse()) s.delete()
  }
}
function paddedBag(
  b: Builder,
  x: number,
  y: number,
  z: number,
  w: number,
  d: number,
  h: number,
) {
  const points: Vec3[] = []
  for (const [height, inset] of [
    [0, 0.6],
    [h * 0.32, 0],
    [h * 0.7, 0.15],
    [h, 1.25],
  ]) {
    const a = w / 2 - inset,
      e = d / 2 - inset,
      k = 1.5
    for (const [px, py] of [
      [-a + k, -e],
      [a - k, -e],
      [a, -e + k],
      [a, e - k],
      [a - k, e],
      [-a + k, e],
      [-a, e - k],
      [-a, -e + k],
    ])
      points.push([x + px, y + py, z + height])
  }
  return b.keep(b.api.Manifold.hull(points))
}
export const importedMeshes=new Map<Kind,MeshData>()
export function propSolid(b: Builder, kind: Kind, wallHeight = 36,nozzle:NozzleProfile='0.4mm') {
  if(kind.startsWith('import-')){
   const m=importedMeshes.get(kind);if(!m)throw Error('Imported prop is unavailable in this session.')
   return b.keep(new b.api.Manifold(new b.api.Mesh({numProp:3,vertProperties:m.positions,triVerts:m.indices})))
  }
  const detail=NOZZLE_SPECS[nozzle]
  const box = b.box.bind(b),
    parts: Manifold[] = []
  if (kind === 'sandbags') {
    parts.push(box(-14, -4.2, 0, 28, 8.4, 5.6))
    for (const x of [-10.4, 0, 10.4])
      parts.push(paddedBag(b, x, 0, 0, 11.2, 14, 5.5))
    for (const x of [-6.9, 6.9])
      parts.push(paddedBag(b, x, 0, 5.1, 14.0, 8.4, 4.9))
  } else if (kind === 'crates') {
    parts.push(box(-8, -6, 0, 16, 12, 10))
    for (const x of [-7.8, 5.6]) parts.push(box(x, -5.9, 9.7, 2.2, 11.8, 2.3))
    for (const y of [-5.7, -1.8, 2.1])
      parts.push(box(-5.7, y, 9.8, 11.4, 3.9-detail.plankGapMm, .2+detail.minGrooveMm))
  } else if (kind === 'boards') {
    parts.push(box(-12, -9, 0, 24, 18, 1.65))
    for (let i = 0; i < 5; i++)
      parts.push(box(-12 + i * 4.8, -9, 1.5, 4.5, 18, 0.9))
  } else if (kind === 'picket') {
    parts.push(box(-4, -4, 0, 8, 8, 2), box(-1.6, -1.6, 1, 3.2, 3.2, 15))
    parts.push(
      b.keep(
        b.api.Manifold.hull([
          [-1.6, -1.6, 15],
          [1.6, -1.6, 15],
          [1.6, 1.6, 15],
          [-1.6, 1.6, 15],
          [0, 0, 18],
        ]),
      ),
    )
  } else {
    // Local +Y points into the trench. The back plate penetrates the host wall.
    parts.push(box(-9, -3, 0, 18, 1.65, wallHeight))
    for (const x of [-9, 6.4]) parts.push(box(x, -3, 0, 2.6, 6, wallHeight))
    for (let z = 5; z < wallHeight - 1; z += 6) {
      // Local (depth,height) polygon extruded along the width.
      const rung = b.prism(
        [
          [-1.6, z - 4],
          [2.4, z],
          [2.4, z + 1.6],
          [-1.6, z + 1.6],
        ],
        16,
      )
      parts.push(b.move(b.rot(b.rot(rung, [90, 0, 0]), [0, 0, 90]), [-8, 0, 0]))
    }
  }
  return b.union(parts)
}
const finishes: Record<Kind, Finish> = {
  sandbags: 'canvas',
  ladder: 'wood',
  boards: 'wood',
  crates: 'crate',
  picket: 'metal',
}
export function extract(s: Manifold, b: Builder): MeshData {
  if (s.status() !== 'NoError' || s.volume() <= 0)
    throw Error('The tile could not be built as a solid.')
  const mesh = s.getMesh(),
    positions = new Float32Array(
      (mesh.vertProperties.length / mesh.numProp) * 3,
    )
  for (let i = 0; i < positions.length / 3; i++)
    for (let k = 0; k < 3; k++)
      positions[i * 3 + k] = mesh.vertProperties[i * mesh.numProp + k]
  const groups = Array.from(mesh.runOriginalID, (id, i) => ({
    start: mesh.runIndex[i],
    count: (mesh.runIndex[i + 1] ?? mesh.triVerts.length) - mesh.runIndex[i],
    ...(b.labels.get(id) ?? { finish: 'earth' as Finish }),
  }))
  return { positions, indices: new Uint32Array(mesh.triVerts), groups }
}
export function libraryMesh(api: ManifoldToplevel, kind: Kind) {
  const b = new Builder(api)
  try {
    return extract(b.mark(propSolid(b, kind), finishes[kind]), b)
  } finally {
    b.release()
  }
}
function socketTool(b: Builder) {
  // Lower 270 degrees of a circle and a tangent 45-degree roof.
  const r = MAGNET_SOCKET_DIAMETER_MM / 2,
    poly: Vec2[] = []
  for (let i = 0; i <= 48; i++) {
    const a = ((135 + (i * 270) / 48) * Math.PI) / 180
    poly.push([r * Math.cos(a), r * Math.sin(a)])
  }
  poly.push([0, r * Math.SQRT2])
  return b.rot(b.prism(poly, MAGNET_SOCKET_DEPTH_MM + 0.1), [90, 0, 0])
}
export function buildTile(api: ManifoldToplevel, t: Tile, mode:'fused'|'base'='fused', draft=false): MeshData {
  if(mode==='base')t={...t,nozzle:'0.4mm'}
  const nozzle=t.nozzle??'0.4mm', spec=NOZZLE_SPECS[nozzle],field=new TileTerrainField(t)
  const b = new Builder(api),
    h = t.size / 2,
    l = layout(t)
  const boxRect = (r: Rect, z: number, d: number) =>
    b.box(r.x0, r.y0, z, r.x1 - r.x0, r.y1 - r.y0, d)
  try {
    const pitch=draft?3.8:nozzle==='0.2mm'?1:1.55
    const seats=t.props.map(p=>footprint(p,p.kind))
    const boardBeds=l.floor.map(f=>{
      const vertical=f.y0===t.width/2 || (t.shape==='Four-Way Cross' && f.y1===-t.width/2)
      return {x0:Math.max(-h+K,f.x0+(vertical?5:1)),x1:Math.min(h-K,f.x1-(vertical?5:1)),y0:Math.max(-h+K,f.y0+(vertical?1:5)),y1:Math.min(h-K,f.y1-(vertical?1:5))}
    })
    const rim:Vec3[]=[]
    for(const z of [0,CHAMFER_MM,1.4]){const extent=z===0?h-CHAMFER_MM:h;for(const x of [-extent,extent])for(const y of [-extent,extent])rim.push([x,y,z])}
    const solids=[b.keep(b.api.Manifold.hull(rim))]
    for(const [regions,surfaceZ] of [[l.floor,B],[l.banks,B+t.height]] as [Rect[],number][]){
     for(const region of regions){
      const overlap=surfaceZ===B?.2:0
      const r={x0:Math.max(-h,region.x0-overlap),x1:Math.min(h,region.x1+overlap),y0:Math.max(-h,region.y0-overlap),y1:Math.min(h,region.y1+overlap)}
      const breaks=[-h+K,h-K],xs=axis(r.x0,r.x1,pitch,breaks),ys=axis(r.y0,r.y1,pitch,breaks)
      const flat=[...seats,...(surfaceZ===B&&t.boards?boardBeds:[]),...(l.step?[l.step]:[])]
      solids.push(b.keep(gridSolid(api,xs,ys,1.2,(x,y)=>{
        const edge=Math.min(x-r.x0,r.x1-x,y-r.y0,r.y1-y)
        const dist=Math.min(Infinity,...flat.map(a=>distanceToRect(x,y,a)))
        // Padding by a cell diagonal keeps interpolation flat over the entire seat.
        const seatMask=smooth((dist-1.5*pitch-HYBRID_LOCATOR_CLEARANCE_MM)/2)
        const reserved=mode==='base'&&seats.some(a=>distanceToRect(x,y,a)<pitch*2+1)?HYBRID_LOCATOR_DEPTH_MM:0
        return surfaceZ+field.displacement(x,y,surfaceZ,reserved)*seatMask*smooth((edge-1.6)/2)
      })))
     }
    }
    let base=b.union(solids)
    const additions: Manifold[] = [],
      recesses: Manifold[] = []
    if (t.boards)
      for (const floor of l.floor) {
        const r=boardBeds[l.floor.indexOf(floor)]
        recesses.push(boxRect(r, B - spec.minGrooveMm, 1))
        const vertical = floor.y0 === t.width / 2 || (t.shape==='Four-Way Cross' && floor.y1===-t.width/2)
        const span = vertical ? r.y1 - r.y0 : r.x1 - r.x0,
          count = Math.max(1, Math.round(span / 6)),
          pitch = span / count
        for (let i = 0; i < count; i++) {
          const a = vertical
            ? {
                ...r,
                y0: r.y0 + i * pitch + spec.plankGapMm/2,
                y1: r.y0 + (i + 1) * pitch - spec.plankGapMm/2,
              }
            : {
                ...r,
                x0: r.x0 + i * pitch + spec.plankGapMm/2,
                x1: r.x0 + (i + 1) * pitch - spec.plankGapMm/2,
              }
          additions.push(b.mark(boxRect(a, B - 1.6, 1.6), 'wood'))
        }
      }
    base=b.mark(b.cut(base,recesses),'earth')
    const cuts=l.walls.map(w=>{
      const panel=b.keep(wallPanel(api,t,w,l.step))
      const finish=t.wallStyle==='Corrugated iron'?'metal':t.wallStyle==='Weathered concrete'?'concrete':'wood'
      return b.mark(b.move(b.rot(b.rot(panel,[90,0,0]),[0,0,w.q*90]),[w.x,w.y,B]),finish)
    })
    base=b.cut(base,cuts)
    if (l.step)
      additions.push(
        b.mark(boxRect(l.step, B - 1.6, STEP_HEIGHT_MM + 1.6), 'wood'),
      )
    if(t.boards)for(const p of t.props){
      if(p.zone==='TRENCH_FLOOR'||p.zone==='TRENCH_WALL')additions.push(b.mark(boxRect(footprint(p,p.kind),B-1.6,1.6),'wood'))
    }
    const cutters:Manifold[]=[]
    for (const p of t.props) {
      const wall=p.zone==='TRENCH_WALL',embed=wall?.8:LIBRARY[p.kind].embedDepthMm
      const stock=propSolid(b,p.kind,t.height+(mode==='fused'?.8:0),nozzle)
      if(mode==='fused'){
        const placed=b.move(b.rot(stock,[0,0,p.q*90]),[p.x,p.y,p.z-embed])
        additions.push(b.mark(placed,finishes[p.kind]??'crate',p.id))
      }else if(!wall){
        const box=stock.boundingBox(),depth=HYBRID_LOCATOR_DEPTH_MM
        const slab=b.box(box.min[0]-1,box.min[1]-1,-1,box.max[0]-box.min[0]+2,box.max[1]-box.min[1]+2,depth+1)
        const outline=b.keep(stock.intersect(slab)).project()
        try{
          const pocket=outline.offset(HYBRID_LOCATOR_CLEARANCE_MM,'Round',2,24)
          try{
            const tool=b.keep(pocket.extrude(depth+.2))
            cutters.push(b.move(b.rot(tool,[0,0,p.q*90]),[p.x,p.y,p.z-depth]))
          }finally{pocket.delete()}
        }finally{outline.delete()}
      }
    }
    if (t.sockets) {
      const cutter = socketTool(b)
      for (let q = 0; q < 4; q++)
        for (const u of [-MAGNET_EDGE_OFFSET_MM, MAGNET_EDGE_OFFSET_MM])
          cutters.push(
            b.rot(b.move(cutter, [u, h + 0.1, MAGNET_CENTER_HEIGHT_MM]), [
              0,
              0,
              90 * q,
            ]),
          )
    }
    const solid = b.rot(b.cut(b.union([base, ...additions]), cutters), [
      0,
      0,
      t.turn * 90,
    ])
    const pieces = solid.decompose()
    try {
      if (pieces.length !== 1)
        throw Error('A feature is disconnected from the tile.')
    } finally {
      for (const p of pieces) p.delete()
    }
    return extract(b.keep(solid.simplify(.001)), b)
  } finally {
    b.release()
  }
}
