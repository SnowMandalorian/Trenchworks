// Types only: this isolated worker has no dependency on the installed workshop.
export type V = [number, number, number]
export type Mesh = { positions: Float32Array; indices: Uint32Array; groups: unknown[] }
