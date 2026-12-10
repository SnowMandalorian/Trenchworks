// Read-only inspection of binary STL coordinates; deliberately separate from export validation.
export type BedMm = readonly [number, number, number]
type XYZ = [number, number, number]
export const REPORT_TRIANGLE_LIMIT = 250_000
export type ModeledVolume =
  | {kind:'unknown';reason:string}
  | {kind:'estimate';cubicMillimeters:number;assumption:string}
const unknownVolume = (reason:string):ModeledVolume => ({kind:'unknown',reason})
const physicalFit = 'Not measured: print a mating and magnet-fit coupon.' as const

export function inspectPrintGeometry(bytes: ArrayBuffer, bedMm?: BedMm) {
  const fail = (reason: string) => ({ ok: false as const, reason, physicalFit, modeledVolume:unknownVolume('Input not analyzed.') })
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
  // A local origin avoids cancellation from large world coordinates. Kahan summation
  // is constant-space and shares the existing bounded triangle pass.
  let origin:XYZ|undefined, sixVolume=0, correction=0, magnitude=0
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
    origin ??= a
    const ax=a[0]-origin[0], ay=a[1]-origin[1], az=a[2]-origin[2]
    const determinant=ax*(uy*vz-uz*vy)+ay*(uz*vx-ux*vz)+az*nz
    const delta=determinant-correction, next=sixVolume+delta
    correction=(next-sixVolume)-delta; sixVolume=next
    magnitude+=Math.abs(ax)*(Math.abs(uy*vz)+Math.abs(uz*vy))+
      Math.abs(ay)*(Math.abs(uz*vx)+Math.abs(ux*vz))+
      Math.abs(az)*(Math.abs(ux*vy)+Math.abs(uy*vx))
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
  const boxVolume=size[0]*size[1]*size[2], tolerance=64*Number.EPSILON*magnitude
  let modeledVolume:ModeledVolume
  if (openEdges||nonManifoldEdges||inconsistentPairs) modeledVolume=unknownVolume('Open, non-manifold or inconsistently oriented surface.')
  else if (components!==1) modeledVolume=unknownVolume('Multiple shells: overlap or cavities not determined.')
  else if (!(sixVolume>tolerance) || sixVolume>6*boxVolume+tolerance) modeledVolume=unknownVolume('Signed volume is negative, zero, or numerically ambiguous.')
  else modeledVolume={kind:'estimate',cubicMillimeters:sixVolume/6,
    assumption:'Signed geometric volume assuming an outward, non-self-intersecting shell; self-intersections not tested. Not filament usage or a print guarantee.'}
  return { ok:true as const, triangleCount:count, units:'STL is unitless; interpreted as millimeters, Z up.',
    modeledVolume, bounds:{minMm:low,maxMm:high,sizeMm:size},
    // Span only, in the supplied orientation; no bed origin or slicer placement assumed.
    fitsBedSpans:bedMm?size.every((n,k)=>n<=bedMm[k]):null, belowBed:low[2]<-.0001,
    edgeConnectedComponents:components, openEdges, nonManifoldEdges, inconsistentPairs,
    steepDownwardFaces:steepFaces, physicalFit,
    limitations:'Exact shared-edge coordinates only. Downward faces assume outward winding. No self-intersection, support, clearance, or slicer simulation.' }
}
