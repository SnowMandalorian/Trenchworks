import type { MeshData } from '../geometry/buildTile'
import type { Tile, Kind } from '../geometry/profile'
export type Request =
  | { action: 'build' | 'export'; revision: number; tile: Tile }
  | { action: 'library' }
export type Reply =
  | { action: 'build'; revision: number; mesh: MeshData }
  | { action: 'export'; revision: number; bytes: ArrayBuffer; name: string }
  | { action: 'library'; items: Record<Kind, MeshData> }
  | {
      action: 'error'
      source: Request['action']
      revision: number
      message: string
    }
