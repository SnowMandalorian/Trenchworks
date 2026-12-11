// Model and STL coordinates are Z-up millimeters; all lengths here are millimeters.
export const MAGNET_SOCKET_DIAMETER_MM = 6.3
export const MAGNET_SOCKET_DEPTH_MM = 2.3
export const MAGNET_EDGE_OFFSET_MM = 45
export const MAGNET_CENTER_HEIGHT_MM = 12
export const FLOOR_MM = 4
export const EDGE_KEEP_OUT_MM = 5
export const STEP_DEPTH_MM = 25
export const STEP_HEIGHT_MM = 12
export const MIN_FEATURE_MM = 1.6
export const BED_MM = 256
export const SHAPES = [
  'Straight',
  '90° Corner',
  'T-Junction',
  'Four-Way Cross',
  'No Man’s Land',
] as const
export type Shape = (typeof SHAPES)[number]
export type Zone = 'BERM_TOP' | 'TRENCH_FLOOR' | 'TRENCH_WALL' | 'FIRING_STEP'
export type BuiltinKind = 'sandbags' | 'boards' | 'ladder' | 'crates' | 'picket'
export type Kind = BuiltinKind | `import-${string}`
export interface PropDefinition {
  label: string
  allowedZones: Zone[]
  width: number
  depth: number
  height: number
  embedDepthMm: number
  allowRotate90: boolean
}
export const LIBRARY: Record<Kind, PropDefinition> = {
  sandbags: {
    label: 'Sandbag cluster',
    allowedZones: ['BERM_TOP'],
    width: 32,
    depth: 14,
    height: 10,
    embedDepthMm: 0.6,
    allowRotate90: true,
  },
  boards: {
    label: 'Duckboard panel',
    allowedZones: ['TRENCH_FLOOR'],
    width: 24,
    depth: 18,
    height: 2.4,
    embedDepthMm: 0.5,
    allowRotate90: true,
  },
  ladder: {
    label: 'Wall ladder',
    allowedZones: ['TRENCH_WALL'],
    width: 18,
    depth: 6,
    height: 36,
    embedDepthMm: 0.8,
    allowRotate90: false,
  },
  crates: {
    label: 'Ammo crates',
    allowedZones: ['TRENCH_FLOOR', 'BERM_TOP', 'FIRING_STEP'],
    width: 16,
    depth: 12,
    height: 12,
    embedDepthMm: 0.5,
    allowRotate90: true,
  },
  picket: {
    label: 'Wire picket',
    allowedZones: ['BERM_TOP'],
    width: 8,
    depth: 8,
    height: 18,
    embedDepthMm: 1,
    allowRotate90: true,
  },
}
export const zoneLabels: Record<Zone, string> = {
  BERM_TOP: 'Berm top',
  TRENCH_FLOOR: 'Trench floor',
  TRENCH_WALL: 'Trench wall',
  FIRING_STEP: 'Firing step',
}
export interface Anchor {
  x: number
  y: number
  z: number
  q: number
  zone: Zone
}
export interface Prop extends Anchor {
  id: string
  kind: Kind
}
export const CHAMFER_MM = 0.4
export const HYBRID_LOCATOR_DEPTH_MM = 0.6
export const HYBRID_LOCATOR_CLEARANCE_MM = 0.15
export const PLATE_SPACING_MM = 4
export type NozzleProfile = '0.4mm' | '0.2mm'
export interface NozzleSpecs {minGrooveMm:number;maxDisplacementMm:number;plankGapMm:number;corrugationAmplitudeMm:number;corrugationPitchMm:number;minPostWidthMm:number;generalClearancePerSideMm:number}
export const NOZZLE_SPECS:Record<NozzleProfile,NozzleSpecs>={
 '0.4mm':{minGrooveMm:.7,maxDisplacementMm:2.2,plankGapMm:.8,corrugationAmplitudeMm:1,corrugationPitchMm:6.5,minPostWidthMm:2,generalClearancePerSideMm:.15},
 '0.2mm':{minGrooveMm:.35,maxDisplacementMm:2.2,plankGapMm:.4,corrugationAmplitudeMm:.7,corrugationPitchMm:4.5,minPostWidthMm:1,generalClearancePerSideMm:.10}
}
export type WallStyle='Timber revetment'|'Corrugated iron'|'Weathered concrete'
export type Theme='Mud & earth'|'Shell-cratered earth'
export interface Tile {
  seed?:number;wear?:number;theme?:Theme;wallStyle?:WallStyle;nozzle?:NozzleProfile
  shape: Shape
  size: number
  width: number
  height: number
  turn: number
  boards: boolean
  step: boolean
  sockets: boolean
  props: Prop[]
}
export const initialTile: Tile = {
  seed:42,wear:.55,theme:'Shell-cratered earth',wallStyle:'Timber revetment',nozzle:'0.4mm',
  shape: 'Straight',
  size: 120,
  width: 58,
  height: 36,
  turn: 0,
  boards: true,
  step: false,
  sockets: true,
  props: [
    {
      kind: 'sandbags',
      id: 'starter-bags',
      zone: 'BERM_TOP',
      x: -15,
      y: 43,
      z: 40,
      q: 0,
    },
  ],
}
