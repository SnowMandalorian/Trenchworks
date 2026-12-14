import type { AssetData } from './assets'

/**
 * A disposable, display-only proxy. Every occurrence of the same vertex gets
 * the same representative. This preserves shared edges across STL records,
 * unlike sampling unrelated facets. No full-resolution vertex/index arrays.
 *
 * One scan builds the bounded index lists. If either fills, halve the lattice
 * in all axes, compact accumulated plane fits and remap surviving triangles
 * in place. Collapsed triangles can never reappear on this nested lattice.
 * Keys use 10 bits per axis, limiting coarsening work to ten passes over the
 * bounded lists, irrespective of source order/size.
 */
export const PREVIEW_LIMIT = 120_000
const cells = PREVIEW_LIMIT
const slots = 1 << 18
const stride = 13 // XYZ sums, count, symmetric normal matrix, RHS
type Bounds = AssetData['bounds']
export class PreviewCluster {
  private readonly links = new Uint32Array(slots)
  private readonly keys = new Uint32Array(cells)
  private readonly next = new Uint32Array(cells)
  private readonly fit = new Float64Array(cells * stride)
  private readonly limits = new Float32Array(cells * 6)
  private readonly index = new Uint32Array(PREVIEW_LIMIT * 3)
  private vertexCount = 0
  private indexCount = 0
  private shift = 0
  private readonly factor: number[]

  constructor(private bounds: Bounds) {
    const size = bounds.max.map((x, i) => x - bounds.min[i])
    const span = Math.max(...size)
    // Keep a thin floor and its top in distinct bins even on wide base plates.
    this.factor = size.map(d => d === 0 ? 0 : Math.max(32, 1024 * d / span) / d)
  }

  private lookup(key: number) {
    // Mix all three axes (structured grids have many equal low-order bits).
    let hash = Math.imul(key ^ (key >>> 16), 0x7feb352d)
    hash = Math.imul(hash ^ (hash >>> 15), 0x846ca68b)
    let slot = (hash ^ (hash >>> 16)) & (slots - 1)
    while (this.links[slot]) {
      const id = this.links[slot] - 1
      if (this.keys[id] === key) return id
      slot = (slot + 1) & (slots - 1)
    }
    const id = this.vertexCount++
    this.links[slot] = id + 1
    this.keys[id] = key
    return id
  }

  private triangle(a: number, b: number, c: number) {
    if (a === b || b === c || c === a) return
    this.index[this.indexCount++] = a
    this.index[this.indexCount++] = b
    this.index[this.indexCount++] = c
  }

  private coarsen() {
    const { links, keys, next, index, fit, limits } = this
    const vertices = this.vertexCount, end = this.indexCount
    this.vertexCount = this.indexCount = 0
    this.shift++
    links.fill(0)
    for (let i = 0; i < vertices; i++) {
      const oldCount = this.vertexCount
      const id = next[i] = this.lookup((keys[i] >>> 1) & (511 | (511 << 10) | (511 << 20)))
      // id <= i; earlier rows can never overwrite an unread row.
      if (id === i) continue
      const from = i * stride, to = id * stride
      if (id === oldCount) {
        fit.copyWithin(to, from, from + stride)
        limits.copyWithin(6 * id, 6 * i, 6 * i + 6)
      } else {
        for (let k = 0; k < stride; k++) fit[to + k] += fit[from + k]
        for (let k = 0; k < 3; k++) {
          limits[6 * id + k] = Math.min(limits[6 * id + k], limits[6 * i + k])
          limits[6 * id + k + 3] = Math.max(limits[6 * id + k + 3], limits[6 * i + k + 3])
        }
      }
    }
    for (let i = 0; i < end; i += 3) this.triangle(next[index[i]], next[index[i + 1]], next[index[i + 2]])
  }

  private vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number, d: number) {
    const { min } = this.bounds, { factor, shift, fit, limits } = this
    const ix = Math.min(1023, (x - min[0]) * factor[0]) >>> shift
    const iy = Math.min(1023, (y - min[1]) * factor[1]) >>> shift
    const iz = Math.min(1023, (z - min[2]) * factor[2]) >>> shift
    const oldCount = this.vertexCount
    const id = this.lookup(ix | (iy << 10) | (iz << 20))
    const k = id * stride, l = id * 6
    if (id === oldCount) {
      fit.fill(0, k, k + stride)
      limits[l] = limits[l + 3] = x
      limits[l + 1] = limits[l + 4] = y
      limits[l + 2] = limits[l + 5] = z
    } else {
      if (x < limits[l]) limits[l] = x
      if (y < limits[l + 1]) limits[l + 1] = y
      if (z < limits[l + 2]) limits[l + 2] = z
      if (x > limits[l + 3]) limits[l + 3] = x
      if (y > limits[l + 4]) limits[l + 4] = y
      if (z > limits[l + 5]) limits[l + 5] = z
    }
    fit[k] += x; fit[k + 1] += y; fit[k + 2] += z; fit[k + 3]++
    fit[k + 4] += nx * nx; fit[k + 5] += nx * ny; fit[k + 6] += nx * nz
    fit[k + 7] += ny * ny; fit[k + 8] += ny * nz; fit[k + 9] += nz * nz
    fit[k + 10] += nx * d; fit[k + 11] += ny * d; fit[k + 12] += nz * d
    return id
  }

  accept(v: Float32Array) {
    while (this.vertexCount + 3 > cells || this.indexCount + 3 > this.index.length) this.coarsen()
    // Derive planes from the actual vertices, not untrusted STL normal records.
    const x = v[3] - v[0], y = v[4] - v[1], z = v[5] - v[2]
    const u = v[6] - v[0], w = v[7] - v[1], t = v[8] - v[2]
    let nx = y * t - z * w, ny = z * u - x * t, nz = x * w - y * u
    const length = Math.sqrt(nx * nx + ny * ny + nz * nz)
    if (!length) return
    nx /= length; ny /= length; nz /= length
    const d = nx * v[0] + ny * v[1] + nz * v[2]
    const a = this.vertex(v[0], v[1], v[2], nx, ny, nz, d)
    const b = this.vertex(v[3], v[4], v[5], nx, ny, nz, d)
    const c = this.vertex(v[6], v[7], v[8], nx, ny, nz, d)
    this.triangle(a, b, c)
  }

  finish() {
    if (this.indexCount < 12) return null // fewer than four surviving faces is not a useful solid proxy
    // Minimize squared distance to incident planes. A small centroid penalty
    // regularizes flat or linear features. Clamp to the actual local envelope,
    // pinning the original extrema (especially the Z=0 underside).
    const { fit, limits, index, bounds } = this
    for (let i = 0; i < this.vertexCount; i++) {
      const k = stride * i, reg = .001 * fit[k + 3]
      const a = fit[k + 4] + reg, b = fit[k + 5], c = fit[k + 6]
      const d = fit[k + 7] + reg, e = fit[k + 8], f = fit[k + 9] + reg
      const x = fit[k + 10] + .001 * fit[k], y = fit[k + 11] + .001 * fit[k + 1], z = fit[k + 12] + .001 * fit[k + 2]
      const A = d*f-e*e, B = c*e-b*f, C = b*e-c*d, D = a*f-c*c, E = b*c-a*e, F = a*d-b*b
      const det = a*A+b*B+c*C
      fit[k] = (A*x+B*y+C*z)/det
      fit[k + 1] = (B*x+D*y+E*z)/det
      fit[k + 2] = (C*x+E*y+F*z)/det
      for (let j = 0; j < 3; j++) {
        const lo = limits[6*i+j], hi = limits[6*i+j+3]
        const value = fit[k + j]
        if (!Number.isFinite(value)) return null
        fit[k + j] = lo === bounds.min[j] ? lo : hi === bounds.max[j] ? hi : Math.max(lo, Math.min(hi, value))
      }
    }
    const output = new Float32Array(this.indexCount * 3)
    for (let i = 0; i < this.indexCount; i++) {
      const k = index[i] * stride
      output[3 * i] = fit[k]; output[3 * i + 1] = fit[k + 1]; output[3 * i + 2] = fit[k + 2]
    }
    return output
  }
}
