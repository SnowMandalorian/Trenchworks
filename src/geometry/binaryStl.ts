import type { MeshData } from './buildTile'

// Read back float32 STL coordinates. Weld by exact position, check oriented
// edge incidence and connectivity, and check the unscaled print orientation.
export function verifyStl(bytes: ArrayBuffer) {
  const v = new DataView(bytes),
    n = v.getUint32(80, true)
  if (!n || 84 + n * 50 !== bytes.byteLength)
    throw Error('Invalid STL triangle table.')
  const vertices = new Map<string, number>(),
    edges = new Map<string, { count: number; balance: number; face: number }>()
  const parent = Array.from({ length: n }, (_, i) => i)
  const root = (i: number): number => {
    while (i !== parent[i]) {
      parent[i] = parent[parent[i]]
      i = parent[i]
    }
    return i
  }
  for (let i = 0; i < n; i++) {
    const p = Array.from({ length: 3 }, (_, j) =>
      Array.from({ length: 3 }, (_, k) =>
        v.getFloat32(84 + i * 50 + 12 + j * 12 + k * 4, true),
      ),
    )
    if (p.flat().some((x) => !Number.isFinite(x)))
      throw Error('Invalid STL coordinate.')
    const normal = cross(p[0], p[1], p[2]),
      len = Math.hypot(...normal)
    if (!len) throw Error('Degenerate STL triangle.')
    if (
      normal[2] / len < -Math.SQRT1_2 - 0.0002 &&
      p.some((pt) => pt[2] > 0.0001)
    )
      throw Error('A downward face exceeds the 45° print limit.')
    const ids = p.map((pt) => {
      const key = pt.join(',')
      if (!vertices.has(key)) vertices.set(key, vertices.size)
      return vertices.get(key)!
    })
    for (let k = 0; k < 3; k++) {
      const a = ids[k],
        b = ids[(k + 1) % 3],
        key = a < b ? a + ',' + b : b + ',' + a,
        sign = a < b ? 1 : -1
      const edge = edges.get(key)
      if (edge) {
        edge.count++
        edge.balance += sign
        parent[root(i)] = root(edge.face)
      } else edges.set(key, { count: 1, balance: sign, face: i })
    }
  }
  if ([...edges.values()].some((e) => e.count !== 2 || e.balance !== 0))
    throw Error('The STL has an open or non-manifold edge.')
  if (parent.some((_, i) => root(i) !== root(0)))
    throw Error('The STL contains separate shells.')
  return n
}
function cross(a: number[], b: number[], c: number[]) {
  const x = b[0] - a[0],
    y = b[1] - a[1],
    z = b[2] - a[2],
    i = c[0] - a[0],
    j = c[1] - a[1],
    k = c[2] - a[2]
  return [y * k - z * j, z * i - x * k, x * j - y * i]
}
export function binaryStl(mesh: MeshData) {
  const n = mesh.indices.length / 3,
    bytes = new ArrayBuffer(84 + 50 * n),
    v = new DataView(bytes)
  new Uint8Array(bytes).set(
    new TextEncoder().encode('Trenchworks terrain | millimeters | Z up'),
  )
  v.setUint32(80, n, true)
  for (let i = 0; i < n; i++) {
    const points = [0, 1, 2].map((j) => {
      const start = mesh.indices[i * 3 + j] * 3
      return Array.from(mesh.positions.subarray(start, start + 3))
    })
    const normal = cross(points[0], points[1], points[2]),
      len = Math.hypot(...normal)
    ;[...normal.map((x) => x / len), ...points.flat()].forEach((x, j) =>
      v.setFloat32(84 + 50 * i + 4 * j, x, true),
    )
  }
  verifyStl(bytes)
  return bytes
}
