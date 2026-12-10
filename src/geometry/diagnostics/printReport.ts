// Read-only inspection of binary STL coordinates; deliberately separate from export validation.
export type BedMm = readonly [number, number, number]
type XYZ = [number, number, number]
export const REPORT_TRIANGLE_LIMIT = 250_000
const physicalFit = 'Not measured: print a mating and magnet-fit coupon.' as const

export function inspectPrintGeometry(bytes: ArrayBuffer, bedMm?: BedMm) {
  const fail = (reason: string) => ({ ok: false as const, reason, physicalFit })
  if (bedMm && (bedMm.length !== 3 || !bedMm.every(n => Number.isFinite(n) && n > 0))) return fail('Invalid bed dimensions.')
  if (bytes.byteLength < 84) return fail('Missing binary STL header or triangle count.')
  const data = new DataView(bytes), count = data.getUint32(80, true)
  if (!count || 84 + count * 50 !== bytes.byteLength) return fail('Invalid binary STL triangle table.')
  if (count > REPORT_TRIANGLE_LIMIT) return fail('Mesh exceeds the diagnostic triangle budget; not inspected.')

  const low: XYZ = [Infinity, Infinity, Infinity], high: XYZ = [-Infinity, -Infinity, -Infinity]
  const parent = Int32Array.from({length: count}, (_, i) => i)
  const find = (i: number) => {
    while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i] }
    return i
  }
  const vertices = new Map<string, number>()
  type Edge = { first: number; uses: number; balance: number }
  const edges = new Map<number, Edge>()
  let steepFaces = 0, components = count
  for (let i = 0; i < count; i++) {
    const ids: number[] = [], p: XYZ[] = []
    for (let j = 0; j < 3; j++) {
      const v: XYZ = [0, 0, 0]
      for (let k = 0; k < 3; k++) {
        const n = data.getFloat32(96 + 50*i + 12*j + 4*k, true)
        if (!Number.isFinite(n)) return fail('Nonfinite vertex coordinate at triangle ' + (i+1) + '.')
        v[k] = n; low[k] = Math.min(low[k], n); high[k] = Math.max(high[k], n)
      }
      p.push(v)
      const key = v.join(','); let id = vertices.get(key)
      if (id === undefined) { id = vertices.size; vertices.set(key, id) }
      ids.push(id)
    }
    const [a,b,c] = p
    const ux=b[0]-a[0], uy=b[1]-a[1], uz=b[2]-a[2], vx=c[0]-a[0], vy=c[1]-a[1], vz=c[2]-a[2]
    const nz=ux*vy-uy*vx, len=Math.hypot(uy*vz-uz*vy, uz*vx-ux*vz, nz)
    if (!len) return fail('Degenerate face at triangle ' + (i+1) + '.')
    // Match exporter's winding-based 45° threshold and Z=0 bed exemption.
    if (nz/len < -Math.SQRT1_2-.0002 && p.some(v=>v[2]>.0001)) steepFaces++
    for (let j=0;j<3;j++) {
      const u=ids[j], v=ids[(j+1)%3], sign=u<v?1:-1
      const key=Math.min(u,v)*(3*count+1)+Math.max(u,v)
      const edge=edges.get(key)
      if (edge) {
        edge.uses++; edge.balance+=sign
        const here=find(i), there=find(edge.first)
        if (here!==there) { parent[here]=there; components-- }
      } else edges.set(key,{first:i,uses:1,balance:sign})
    }
  }
  let openEdges=0, nonManifoldEdges=0, inconsistentPairs=0
  for (const {uses,balance} of edges.values()) {
    if (uses===1) openEdges++
    else if (uses>2) nonManifoldEdges++
    else if (balance!==0) inconsistentPairs++
  }
  const size: XYZ=[high[0]-low[0],high[1]-low[1],high[2]-low[2]]
  return { ok:true as const, triangleCount:count, units:'STL is unitless; interpreted as millimeters, Z up.',
    bounds:{minMm:low,maxMm:high,sizeMm:size},
    // Span only, in the supplied orientation; no bed origin or slicer placement assumed.
    fitsBedSpans:bedMm?size.every((n,k)=>n<=bedMm[k]):null, belowBed:low[2]<-.0001,
    edgeConnectedComponents:components, openEdges, nonManifoldEdges, inconsistentPairs,
    steepDownwardFaces:steepFaces, physicalFit,
    limitations:'Exact shared-edge coordinates only. Downward faces assume outward winding. No self-intersection, support, clearance, or slicer simulation.' }
}
