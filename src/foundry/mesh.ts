import { Ray, Vector3 } from 'three'
import type { Vec3 } from 'manifold-3d'
import { triangles } from '../geometry/importProp'
import type { MeshData } from '../geometry/buildTile'
import { NOZZLE_SPECS, type NozzleProfile } from '../geometry/profile'

export type Mesh = MeshData
export type V = Vec3
export const MAX_BYTES = 24 * 1024 ** 2
export const MAX_FACES = 250000
export async function digest(data: ArrayBuffer) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('')
}
export function checkVector(p: V) {
  if (p.length !== 3 || !p.every(Number.isFinite)) throw Error('Expected three finite coordinates.')
  return p
}
// Exact position indexing, no tolerance welding. Preserve each face including duplicates.
export function indexMesh(p: ArrayLike<number>, ix?: ArrayLike<number>) {
  const n = ix?.length ?? p.length / 3
  if (!n || n % 3 || n > MAX_FACES * 3 || p.length % 3)
    throw Error('Expected 1–' + MAX_FACES + ' triangular faces.')
  const positions = new Float32Array(n * 3),
    indices = new Uint32Array(n),
    seen = new Map<string, number>()
  for (let i = 0; i < n; i++) {
    const offset = 3 * (ix ? ix[i] : i)
    const x = Math.fround(p[offset]),
      y = Math.fround(p[offset + 1]),
      z = Math.fround(p[offset + 2])
    if (!Number.isFinite(x + y + z))
      throw Error('Invalid coordinate on triangle ' + (1 + Math.floor(i / 3)))
    const k = x + ',' + y + ',' + z
    let id = seen.get(k)
    if (id === undefined) {
      id = seen.size
      seen.set(k, id)
      positions.set([x, y, z], 3 * id)
    }
    indices[i] = id
  }
  return { positions: positions.slice(0, 3 * seen.size), indices, groups: [] } as Mesh
}
function ascii(data: ArrayBuffer) {
  const input = new TextDecoder('utf-8', { fatal: true }).decode(data)
  const token = /\S+/gy
  let pos = 0
  function read() {
    while (pos < input.length && /\s/.test(input[pos])) pos++
    token.lastIndex = pos
    const word = token.exec(input)?.[0] ?? ''
    pos += word.length
    return word.toLowerCase()
  }
  function need(name: string) {
    if (read() !== name)
      throw Error('Malformed ASCII STL near byte ' + pos + ' (expected ' + name + ').')
  }
  function number() {
    const raw = read()
    if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/.test(raw) || !Number.isFinite(+raw))
      throw Error('Invalid number in ASCII STL.')
    return +raw
  }
  function skipName() {
    while (pos < input.length && !/[\r\n]/.test(input[pos])) pos++
  }
  const points: number[] = []
  let word = read()
  do {
    if (word !== 'solid') throw Error('Invalid STL header or binary length.')
    skipName()
    const start = points.length
    while ((word = read()) === 'facet') {
      if (points.length >= 9 * MAX_FACES) throw Error('Too many faces.')
      need('normal')
      number()
      number()
      number()
      need('outer')
      need('loop')
      for (let i = 0; i < 3; i++) {
        need('vertex')
        points.push(number(), number(), number())
      }
      need('endloop')
      need('endfacet')
    }
    if (word !== 'endsolid' || points.length === start) throw Error('Incomplete ASCII STL.')
    skipName()
    word = read()
  } while (word)
  return indexMesh(points)
}
export async function decode(name: string, data: ArrayBuffer) {
  if (!data.byteLength || data.byteLength > MAX_BYTES)
    throw Error('Select a nonempty file up to 24 MiB.')
  if (/\.glb$/i.test(name)) {
    // Limit materialization before GLTFLoader allocates sparse accessors or instanced data.
    const view = new DataView(data)
    if (
      data.byteLength < 20 ||
      view.getUint32(0, true) !== 0x46546c67 ||
      view.getUint32(4, true) !== 2 ||
      view.getUint32(8, true) !== data.byteLength ||
      view.getUint32(16, true) !== 0x4e4f534a
    )
      throw Error('Invalid GLB 2 header.')
    const json = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 20, view.getUint32(12, true))))
    let count = 0
    for (const a of json.accessors ?? []) {
      if (
        !Number.isSafeInteger(a.count) ||
        a.count < 1 ||
        a.count > 540000 ||
        (count += a.count) > 3000000
      )
        throw Error('GLB exceeds accessor budget.')
    }
    if (
      json.skins?.length ||
      json.animations?.length ||
      json.nodes?.some((n: any) => n.extensions?.EXT_mesh_gpu_instancing) ||
      json.meshes?.some((m: any) =>
        m.primitives.some((p: any) => p.targets?.length || (p.mode ?? 4) !== 4),
      )
    )
      throw Error('Bake static triangle geometry before import.')
    const { points, indices } = await triangles(name, data)
    // GLB meters to millimeters, Y-up conversion is in the shared loader.
    return indexMesh(
      points.map((x) => x * 1000),
      indices,
    )
  }
  if (!/\.stl$/i.test(name)) throw Error('Choose STL or embedded GLB.')
  const view = new DataView(data),
    n = data.byteLength >= 84 ? view.getUint32(80, true) : 0
  if (84 + 50 * n !== data.byteLength) return ascii(data)
  if (!n || n > MAX_FACES) throw Error('STL face budget exceeded or empty mesh.')
  const points = new Float32Array(n * 9)
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++)
      if (!Number.isFinite(view.getFloat32(84 + 50 * i + 4 * k, true)))
        throw Error('Invalid facet normal.')
    for (let j = 0; j < 9; j++) points[i * 9 + j] = view.getFloat32(96 + 50 * i + 4 * j, true)
  }
  return indexMesh(points)
}
export function bounds({ positions: p }: Mesh) {
  const low: V = [Infinity, Infinity, Infinity],
    high: V = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < p.length; i++) {
    if (!Number.isFinite(p[i])) throw Error('Nonfinite mesh.')
    const k = i % 3
    low[k] = Math.min(low[k], p[i])
    high[k] = Math.max(high[k], p[i])
  }
  if (!p.length || p.length % 3) throw Error('Empty vertex table.')
  return { low, high, mm: high.map((v, i) => v - low[i]) as V }
}
// Limited non-adjacent triangle crossing test. Coplanar contact is deliberately inconclusive.
function crossings({ positions: p, indices: ix }: Mesh) {
  const n = ix.length / 3
  if (n > 600) return null
  const v = Array.from(ix, (i) => new Vector3().fromArray(p, 3 * i)),
    ray = new Ray(),
    hit = new Vector3()
  function intersects(i: number, j: number) {
    for (let k = 0; k < 3; k++) {
      const a = v[i + k],
        b = v[i + ((k + 1) % 3)]
      ray.origin.copy(a)
      ray.direction.subVectors(b, a).normalize()
      if (
        ray.intersectTriangle(v[j], v[j + 1], v[j + 2], false, hit) &&
        hit.distanceToSquared(a) < a.distanceToSquared(b) - 1e-12 &&
        hit.distanceToSquared(a) > 1e-12
      )
        return true
    }
    return false
  }
  for (let i = 0; i < ix.length; i += 3)
    for (let j = 0; j < i; j += 3) {
      if (ix.subarray(i, i + 3).some((id) => ix[j] === id || ix[j + 1] === id || ix[j + 2] === id))
        continue
      if (intersects(i, j) || intersects(j, i)) return [j / 3, i / 3]
    }
  return []
}
export function inspect(mesh: Mesh, nozzle: NozzleProfile = '0.4mm') {
  const { positions: p, indices: ix } = mesh,
    n = ix.length / 3
  if (!Number.isInteger(n) || !n || n > MAX_FACES)
    throw Error('Inspection face budget exceeded or empty mesh.')
  const box = bounds(mesh),
    radix = p.length / 3 + 1
  const parent = Int32Array.from({ length: n }, (_, i) => i)
  function root(i: number) {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]]
      i = parent[i]
    }
    return i
  }
  const edges = new Map<number, number>(),
    faces = new Set<string>(),
    badEdges = new Set<number>()
  const duplicate: number[] = [],
    degenerate: number[] = [],
    steep: number[] = [],
    volume = new Float64Array(n)
  let area = 0,
    winding = 0,
    minEdge = Infinity,
    smallEdges = 0
  const rests = [0, 0, 0, 0, 0, 0]
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3(),
    normal = new Vector3(),
    origin = new Vector3(...box.low)
  for (let i = 0; i < n; i++) {
    const ids = ix.subarray(i * 3, i * 3 + 3)
    if (ids.some((x) => x >= radix - 1)) throw Error('Invalid vertex index.')
    const key = ids.slice().sort().join(',')
    if (faces.has(key)) duplicate.push(i)
    faces.add(key)
    a.fromArray(p, 3 * ids[0])
    b.fromArray(p, 3 * ids[1])
    c.fromArray(p, 3 * ids[2])
    normal.subVectors(b, a).cross(c.clone().sub(a))
    const len = normal.length()
    if (!len) degenerate.push(i)
    else {
      area += len / 2
      volume[i] = normal.dot(a.clone().sub(origin)) / 6
      if (normal.z / len < -Math.SQRT1_2 - 0.0002 && Math.max(a.z, b.z, c.z) > box.low[2] + 0.0001)
        steep.push(i)
      for (let k = 0; k < 6; k++) {
        const axis = k % 3,
          limit = k < 3 ? box.low[axis] : box.high[axis]
        if (ids.every((id) => Math.abs(p[3 * id + axis] - limit) < 0.0001)) rests[k] += len / 2
      }
    }
    for (let j = 0; j < 3; j++) {
      const x = ids[j],
        y = ids[(j + 1) % 3],
        code = Math.min(x, y) * radix + Math.max(x, y),
        sign = x < y ? 1 : -1
      const old = edges.get(code)
      if (old === undefined) {
        edges.set(code, sign * (i + 1))
        const length = Math.hypot(
          p[3 * x] - p[3 * y],
          p[3 * x + 1] - p[3 * y + 1],
          p[3 * x + 2] - p[3 * y + 2],
        )
        minEdge = Math.min(minEdge, length)
        if (length < NOZZLE_SPECS[nozzle].minGrooveMm) smallEdges++
      } else {
        const other = (Math.abs(old) - 1) % n
        parent[root(i)] = root(other)
        if (Math.abs(old) > n) badEdges.add(code)
        else {
          if (Math.sign(old) === sign) winding++
          edges.set(code, Math.sign(old) * (Math.abs(old) + n))
        }
      }
    }
  }
  let open = 0
  for (const val of edges.values()) if (Math.abs(val) <= n) open++
  const labels = new Uint32Array(n),
    ids = new Map<number, number>(),
    shells: { faces: number; volume: number; minZ: number }[] = []
  for (let i = 0; i < n; i++) {
    const r = root(i)
    if (!ids.has(r)) {
      ids.set(r, ids.size)
      shells.push({ faces: 0, volume: 0, minZ: Infinity })
    }
    const s = shells[(labels[i] = ids.get(r)!)]
    s.faces++
    s.volume += volume[i]
    for (let j = 0; j < 3; j++) s.minZ = Math.min(s.minZ, p[3 * ix[3 * i + j] + 2])
  }
  const inverted = shells.filter((s) => s.volume < 0).length,
    floating = shells.filter((s) => s.minZ > box.low[2] + 0.0001).length
  const watertight = !open && !badEdges.size && !winding && !degenerate.length && !duplicate.length
  const crossing = crossings(mesh)
  const solid = watertight && shells.every((s) => s.volume > 0) && !crossing?.length
  const warnings: string[] = []
  if (open || badEdges.size) warnings.push('Close holes and rebuild branching edges before cutting.')
  if (winding || inverted) warnings.push('Check winding and cavity orientation.')
  if (duplicate.length || degenerate.length)
    warnings.push('Review duplicate and zero-area faces before cleanup.')
  if (floating) warnings.push('Separate or embed elevated shells.')
  if (steep.length) warnings.push('Review supports or change the bed face.')
  if (crossing?.length) warnings.push('Resolve intersecting triangles.')
  if (Math.min(...box.mm) < NOZZLE_SPECS[nozzle].minGrooveMm)
    warnings.push('Extremely thin overall span.')
  if (smallEdges) warnings.push('Short edges detected. Inspect fine detail at ' + nozzle + ' in slicer.')
  if (n > 180000 || n / area > 100) warnings.push('Dense mesh. Consider extracting smaller parts.')
  return {
    labels,
    duplicate,
    degenerate,
    report: {
      ...box,
      triangles: n,
      vertices: p.length / 3,
      repeatedCorners: ix.length - p.length / 3,
      area,
      volume: shells.reduce((a, s) => a + s.volume, 0),
      shells: shells.length,
      open,
      nonManifold: badEdges.size,
      winding,
      inverted,
      floating,
      duplicates: duplicate.length,
      degenerate: degenerate.length,
      steep: steep.length,
      steepSample: steep.slice(0, 8),
      crossing,
      minEdge,
      smallEdges,
      nozzle,
      watertight,
      solid,
      warnings,
      bedFace: Math.max(...rests)
        ? ['-X', '-Y', '-Z', '+X', '+Y', '+Z'][rests.indexOf(Math.max(...rests))]
        : null,
      bytes: p.byteLength + ix.byteLength,
    },
  }
}
export type Report = ReturnType<typeof inspect>['report']
