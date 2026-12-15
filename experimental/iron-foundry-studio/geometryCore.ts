import type { Manifold, ManifoldToplevel } from 'manifold-3d'
import { clean } from './localRepair'
import { crossings } from './intersections'
import { Matrix4 } from 'three'
import { bounds, type Mesh } from '../../src/foundry/mesh'
import { transform } from '../../src/foundry/operations'
import { Builder, extract } from '../../src/geometry/buildTile'
import { encodeMesh } from '../../src/geometry/binaryStl'
import { checkRequest, STUDIO_SOLID_FACES, type GeometryPart, type GeometryRequest } from './geometryContract'
import { audit, orientClosedShell, readSource, signedVolume } from './geometryTopology'

function requireVolume(actual: number, expected: number) {
  if (!Number.isFinite(actual) || !Number.isFinite(expected) || actual <= 0 || expected <= 0 ||
      Math.abs(actual - expected) > Math.max(1e-10, expected * 2e-5))
    throw Error('Geometry failed a volume check. Check scale, position and intersecting surfaces.')
}

export function place(source: Mesh, part: GeometryPart) {
  const { position: [x, y, z], rotation, scale: s, mirror } = part
  const a = (rotation % 360) * Math.PI / 180
  if (!a && s === 1 && !mirror && !x && !y && !z) return source
  // Snap only the mathematical zeros of exact cardinal rotations, not nearby angles.
  const c = Math.abs(rotation % 180) === 90 ? 0 : Math.cos(a)
  const t = rotation % 180 === 0 ? 0 : Math.sin(a)
  const sx = mirror ? -s : s
  // transform() reverses winding when the determinant is negative.
  const world = transform(source, new Matrix4().set(
    c * sx, -t * s, 0, x,
    t * sx,  c * s, 0, y,
    0, 0, s, z,
    0, 0, 0, 1,
  ))
  requireVolume(signedVolume(world), signedVolume(source) * (s ** 3))
  return world
}

function verifySolid(shape: Manifold) {
  if (shape.status() !== 'NoError' || shape.isEmpty() || !Number.isFinite(shape.volume()) || shape.volume() <= 0)
    throw Error('The solid kernel returned an invalid or empty result. Nothing was replaced.')
  if (shape.numTri() > STUDIO_SOLID_FACES)
    throw Error('Result exceeds the Studio limit of 1,100,000 facets. No detail was reduced.')
  return shape
}

function embedded(mesh:Mesh){
  if(crossings(mesh,1).length)throw Error('Crossing surfaces. Try Repair a copy on each original before Join, or Group to keep separate pieces.')
}
export function load(b: Builder, mesh: Mesh, fusion=false) {
  if(fusion)embedded(mesh)
  const check = audit(mesh,fusion)
  const input = new b.api.Mesh({ numProp: 3, vertProperties: mesh.positions, triVerts: mesh.indices, ...(fusion?{faceID:Uint32Array.from({length:mesh.indices.length/3},(_,i)=>i)}:{}) })
  const shape = verifySolid(b.keep(new b.api.Manifold(input)))
  const received=extract(shape,b)
  if(fusion)audit(received,true).restore([mesh])
  check.compare(received)
  requireVolume(shape.volume(), check.volume)
  return shape
}

// Grow a connected union. A bridge may appear after either end in selection order.
// Broad-phase overlap is never sufficient; use actual intersection volume.
function join(b: Builder, inputs: Manifold[]) {
  let current = inputs[0]
  const pending = inputs.slice(1)
  try {
    while (pending.length) {
      const a = current.boundingBox()
      let overlap = 0
      const i = pending.findIndex((other) => {
        const box = other.boundingBox()
        if (a.min.some((v, k) => v >= box.max[k] || a.max[k] <= box.min[k])) return false
        const common = current.intersect(other)
        try {
          if (common.status() !== 'NoError' || !Number.isFinite(common.volume()))
            throw Error('Could not verify the overlap between parts.')
          overlap = common.volume()
          return overlap > Math.max(1e-9, Math.min(current.volume(), other.volume()) * 1e-7)
        } finally {
          common.delete()
        }
      })
      if (i === -1) throw Error('Join requires overlapping volume. Move separated or just-touching parts into one another.')
      const [other] = pending.splice(i, 1)
      const target = current.volume() + other.volume() - overlap
      const result = current.add(other)
      try {
        verifySolid(result)
        requireVolume(result.volume(), target)
      } catch (error) {
        result.delete()
        throw error
      }
      if (current !== inputs[0]) current.delete()
      current = result
    }
    return b.keep(current)
  } catch (error) {
    if (current !== inputs[0]) current.delete()
    throw error
  }
}

type Cap = { z: number, bottom: boolean }

function trim(b: Builder, input: Manifold, job: GeometryRequest, caps: Cap[]) {
  const z = job.z!, below = job.kind === 'cut' && job.keep === 'below'
  const { min, max } = input.boundingBox()
  const low = below ? min[2] : z
  const high = below ? z : job.kind === 'crop' ? job.maxZ! : max[2]
  if (high <= min[2] || low >= max[2] || (low <= min[2] && high >= max[2]))
    throw Error('Set a cutting plane inside the selected part’s world Z range.')
  let shape = input
  if (low > min[2]) {
    shape = verifySolid(b.keep(shape.trimByPlane([0, 0, 1], low)))
    caps.push({ z: job.kind === 'flatten' ? 0 : low, bottom: true })
  }
  if (high < max[2]) {
    shape = verifySolid(b.keep(shape.trimByPlane([0, 0, -1], -high)))
    caps.push({ z: high, bottom: false })
  }
  if (shape.volume() >= input.volume()) throw Error('The trim did not remove material.')
  return job.kind === 'flatten' ? verifySolid(b.move(shape, [0, 0, -z])) : shape
}

function verifyCaps(mesh: Mesh, caps: Cap[]) {
  const box = bounds(mesh), p = mesh.positions, ix = mesh.indices
  for (const { z, bottom } of caps) {
    const tolerance = Math.max(1e-6, Math.abs(z) * 2e-7)
    const limit = bottom ? box.low[2] : box.high[2]
    if (Math.abs(limit - z) > tolerance) throw Error('Result does not end at the requested Z plane.')
    let area = 0
    for (let i = 0; i < ix.length; i += 3) {
      const a = 3 * ix[i], b = 3 * ix[i + 1], c = 3 * ix[i + 2]
      if (Math.abs(p[a + 2] - z) > tolerance || Math.abs(p[b + 2] - z) > tolerance ||
          Math.abs(p[c + 2] - z) > tolerance) continue
      area += (p[b] - p[a]) * (p[c + 1] - p[a + 1]) - (p[b + 1] - p[a + 1]) * (p[c] - p[a])
    }
    if (!(bottom ? area < 0 : area > 0)) throw Error('Could not verify the oriented cap at the requested height.')
  }
}

// Worker entry also accepts an injected kernel for the same tests under Node.
export async function executeGeometry(api: ManifoldToplevel, job: GeometryRequest, report:(details:object)=>void=()=>{}): Promise<ArrayBuffer> {
  checkRequest(job)
  const b = new Builder(api)
  try {
    const sources:Mesh[]=[]
    const fusion=job.parts.length>1
    const inputs: Manifold[] = [], caps: Cap[] = []
    let original: Mesh | undefined
    let total = 0
    for (const part of job.parts) {
      const source = await readSource(part.bytes)
      if ((total += source.indices.length / 3) > STUDIO_SOLID_FACES)
        throw Error('Combined Studio solid job exceeds 1,100,000 facets.')
      if(job.kind==='mend'){
        const {mesh,report:details}=clean(source)
        const fixed=mesh // Keep source coordinates. Table retains the pose separately.
        const bytes=encodeMesh(fixed)
        const actual=await readSource(bytes)
        embedded(actual)
        audit(actual).compare(fixed)
        report(details)
        return bytes
      }
      const placed = place(job.kind === 'repair' ? orientClosedShell(source) : source, part)
      if(job.kind==='export'&&!fusion){
        // Reopened joins may enclose cavities. No Boolean or retriangulation
        // is necessary to serialize a rigid placement.
        const bytes=encodeMesh(placed)
        new Uint8Array(bytes,0,80).fill(0)
        new Uint8Array(bytes).set(new TextEncoder().encode('Iron Foundry Studio | working copy only | mm Z-up | not print-qualified'))
        const actual=await readSource(bytes)
        embedded(actual)
        audit(actual,true).compare(placed)
        return bytes
      }
      if (job.parts.length === 1) original = placed
      sources.push(placed)

    }
    // Floating-point CSG need not emit the same seam for A+B and B+A.
    // Canonical spatial order makes the result independent of selection.
    if(fusion){
      const boxes=new Map(sources.map(m=>[m,bounds(m)]))
      sources.sort((a,b)=>{
        const A=boxes.get(a)!,B=boxes.get(b)!
        for(const key of ['low','high'] as const)for(let i=0;i<3;i++){
          const diff=A[key][i]-B[key][i]
          if(diff)return diff
        }
        for(const key of ['positions','indices'] as const){
          const x=a[key],y=b[key]
          if(x.length!==y.length)return x.length-y.length
          for(let i=0;i<x.length;i++)if(x[i]!==y[i])return x[i]-y[i]
        }
        return 0
      })
    }
    // Manifold also assigns run IDs in construction order. Fix both orders
    // before comparing serialized bytes, including restored triangles.
    for(const mesh of sources)inputs.push(load(b,mesh,fusion))
    const shape = inputs.length > 1 ? join(b, inputs) :
      (job.kind === 'export' || job.kind === 'repair') ? inputs[0] : trim(b, inputs[0], job, caps)
    const output = extract(shape, b)
    if(fusion){
      const restored=audit(output,true).restore(sources)
      report({restored})
    }
    const bytes = encodeMesh(output)
    const head = new Uint8Array(bytes, 0, 80)
    head.fill(0)
    head.set(new TextEncoder().encode('Iron Foundry Studio | working copy only | mm Z-up | not print-qualified'))
    // Re-index actual serialized coordinates; check the output, not the viewport.
    const readback = await readSource(bytes)
    if(fusion&&crossings(readback,1).length)
      throw Error('The new seam crosses itself. Try a different overlap or Group the pieces.')
    const check = audit(readback,fusion)
    if(fusion&&check.restore(sources))throw Error('Lost detail outside the seam.')
    check.compare(output)
    requireVolume(check.volume, shape.volume())
    verifyCaps(readback, caps)
    if (original && caps.length) {
      const low = caps.some((cap) => cap.bottom) ? job.z! : -Infinity
      const high = caps.find((cap) => !cap.bottom)?.z ?? Infinity
      check.retained(original, low, high, job.kind === 'flatten' ? -job.z! : 0)
    }
    return bytes
  } finally {
    b.release()
  }
}
