import * as THREE from 'three'
import type { MeshData } from '../geometry/buildTile'
import { geometryFor, materialFor } from '../viewport/rendering'
import { fitTileStudio, type StudioView as View } from './tileStudioFrame'

// All presets are 4:3 so selecting more pixels never alters the composition.
export const studioSizes = {
  standard: { width: 960, height: 720 },
  large: { width: 1920, height: 1440 },
} as const
export type StudioSize = keyof typeof studioSizes

/** Input bounds are in Three world space after the tile's Z-up to Y-up rotation. */
export function studioCamera(bounds: THREE.Box3, view: View) {
  const aspect = studioSizes.standard.width / studioSizes.standard.height
  const { center, direction, up, radius, half } = fitTileStudio(bounds.min, bounds.max, view, aspect)
  const camera = new THREE.OrthographicCamera(-half * aspect, half * aspect, half, -half, radius * .1, radius * 8)
  camera.position.set(center.x + direction.x * radius * 3, center.y + direction.y * radius * 3,
    center.z + direction.z * radius * 3)
  camera.up.set(up.x,up.y,up.z)
  camera.lookAt(center.x,center.y,center.z)
  camera.updateMatrixWorld()
  camera.updateProjectionMatrix()
  return camera
}

/** Explicit, one-shot offscreen capture; does not share or modify the live workspace. */
export function renderTileStudio(
  mesh: MeshData, style: 'ember'|'moon'|'overcast', view: View, size: StudioSize = 'standard',
  createRenderer = () => new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }),
): { clay: string; styled: string; width: number; height: number } {
  if (!mesh.positions.length || !mesh.indices.length) throw new Error('Build a tile before rendering it.')
  let renderer: THREE.WebGLRenderer
  try {
    renderer = createRenderer()
  } catch {
    throw new Error('Tile Studio needs WebGL 2. Enable hardware acceleration or try a WebGL-capable browser.')
  }
  const resources: {dispose(): void}[] = []
  const own = <T extends {dispose(): void}>(r: T): T => { resources.push(r); return r }
  try {
    const { width, height } = studioSizes[size]
    renderer.setPixelRatio(1) // Export pixels, never the device pixel ratio.
    renderer.setSize(width, height, false)
    const gl = renderer.getContext()
    if (gl.drawingBufferWidth !== width || gl.drawingBufferHeight !== height) {
      throw new Error('The device cannot capture the selected dimensions.')
    }
    renderer.setClearColor(0x30343a)
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    const scene = new THREE.Scene()
    const geometry = own(geometryFor(mesh))
    const clay = own(new THREE.MeshStandardMaterial({color: '#c5b6a4', roughness: .95, flatShading: true}))
    const tile = new THREE.Mesh<THREE.BufferGeometry, THREE.Material | THREE.Material[]>(geometry, clay)
    tile.rotation.x = -Math.PI / 2
    tile.castShadow = tile.receiveShadow = true
    scene.add(tile)
    const bounds = new THREE.Box3().setFromObject(tile)
    const camera = studioCamera(bounds, view)
    const center = bounds.getCenter(new THREE.Vector3())
    const r = bounds.getSize(new THREE.Vector3()).length() / 2
    const floor = new THREE.Mesh(own(new THREE.PlaneGeometry(r * 16, r * 16)),
      own(new THREE.MeshStandardMaterial({ color: '#44474a', roughness: 1 })))
    floor.rotation.x = -Math.PI / 2
    floor.position.set(center.x, bounds.min.y - r * .003, center.z)
    floor.receiveShadow = true
    scene.add(floor)
    const hemi = new THREE.HemisphereLight(0xfff6e9, 0x9e9791, 1.45)
    const key = new THREE.DirectionalLight(0xfff2df, 2.8)
    key.position.copy(center).addScaledVector(new THREE.Vector3(-1,1.6,.9), r * 2)
    key.target.position.copy(center)
    const sc = key.shadow.camera
    sc.left = sc.bottom = -r * 1.35; sc.right = sc.top = r * 1.35
    sc.near = r * .1; sc.far = r * 8; sc.updateProjectionMatrix()
    key.shadow.mapSize.set(1024,1024)
    key.shadow.normalBias = r * .001
    key.castShadow = true
    own(key.shadow)
    scene.add(hemi, key, key.target)
    const shot = () => {
      renderer.render(scene,camera)
      if (renderer.getContext().isContextLost()) throw new Error('WebGL context lost. Try rendering the tile again.')
      const png = renderer.domElement.toDataURL('image/png')
      if (!png.startsWith('data:image/png;base64,')) throw new Error('The browser could not capture the tile.')
      return png
    }
    const first = shot()
    const finishes = new Map<string, THREE.Material>()
    tile.material = mesh.groups.map(group => {
      let mat = finishes.get(group.finish)
      if (!mat) { mat = own(materialFor(group.finish)); finishes.set(group.finish,mat) }
      return mat
    })
    if (!tile.material.length) tile.material = own(materialFor('earth'))
    const warm = style === 'ember'
    hemi.color.setHex(warm ? 0xffdbb5 : 0xc2d8ff)
    hemi.groundColor.setHex(warm ? 0x7c655c : 0x596789)
    key.color.setHex(warm ? 0xffb674 : 0xbdd9ff)
    const rim = new THREE.DirectionalLight(warm ? 0xaacaff : 0xc4acff, 1.7)
    // A soft neutral sky and subdued olive bounce, without tinting the clay reference.
    if (style === 'overcast') {
      hemi.color.setHex(0xe4edf0); hemi.groundColor.setHex(0x928b72); hemi.intensity = 2.3
      key.color.setHex(0xfff5e6); key.intensity = 1.25
      rim.color.setHex(0xdbe9ea); rim.intensity = .6
      floor.material.color.setHex(0x59615d)
    }
    rim.position.copy(center).addScaledVector(new THREE.Vector3(1,.7,-1), r * 2)
    rim.target.position.copy(center)
    scene.add(rim,rim.target)
    return { clay: first, styled: shot(), width, height }
  } finally {
    try { for (const r of resources.reverse()) r.dispose() }
    finally { try { renderer.dispose() } finally { renderer.forceContextLoss() } }
  }
}
