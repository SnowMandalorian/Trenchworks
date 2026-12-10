import type { ManifoldToplevel, Vec2, Vec3 } from 'manifold-3d'
import { Builder, extract } from '../buildTile'
import { initialTile, CHAMFER_MM, FLOOR_MM, MAGNET_SOCKET_DIAMETER_MM, MAGNET_SOCKET_DEPTH_MM, MAGNET_EDGE_OFFSET_MM, MAGNET_CENTER_HEIGHT_MM } from '../profile'

/** Untextured tabletop prototype. Edge order: north (+Y), east, south, west. */
export function fourWayCross(api: ManifoldToplevel, sockets = true, quarterTurns = 0) {
  if (!Number.isInteger(quarterTurns)) throw new Error('Expected an integer quarter turn.')
  const b = new Builder(api)
  const half = initialTile.size / 2, inner = initialTile.width / 2
  try {
    const rim: Vec3[] = []
    for (const z of [0, CHAMFER_MM, FLOOR_MM]) {
      const extent = half - (z === 0 ? CHAMFER_MM : 0)
      for (const x of [-extent, extent]) for (const y of [-extent, extent]) rim.push([x,y,z])
    }
    const stock = [b.keep(api.Manifold.hull(rim))]
    for (const x of [-half, inner]) for (const y of [-half, inner])
      stock.push(b.box(x,y,FLOOR_MM,half-inner,half-inner,initialTile.height))
    const body = b.union(stock)
    const cuts = []
    if (sockets) {
      const r = MAGNET_SOCKET_DIAMETER_MM / 2
      const poly: Vec2[] = Array.from({length:49}, (_,i) => {
        const a = (135 + 270*i/48)*Math.PI/180
        return [r*Math.cos(a), r*Math.sin(a)]
      })
      poly.push([0,r*Math.SQRT2])
      const tool = b.rot(b.prism(poly,MAGNET_SOCKET_DEPTH_MM + .1),[90,0,0])
      for (let q=0;q<4;q++) for (const u of [-MAGNET_EDGE_OFFSET_MM,MAGNET_EDGE_OFFSET_MM])
        cuts.push(b.rot(b.move(tool,[u,half+.1,MAGNET_CENTER_HEIGHT_MM]),[0,0,90*q]))
    }
    return extract(b.rot(b.cut(body,cuts),[0,0,90*(quarterTurns%4)]),b)
  } finally { b.release() }
}
