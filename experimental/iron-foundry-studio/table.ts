import type {Fit, PlacementPreview} from './terrain'
import { createNudges } from './nudgeOverlay'
import * as THREE from 'three'
import { createWorkbench } from './workbench'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { positionOnSurface, supportHit, type PlacementBounds } from './surfacePlacement'
import { addFinishControl, makeFinishPalette, type Finish } from './tableFinish'

type XYZ = [number, number, number]
export type TablePiece = {
  group?:string
  hash?:string
  reference?:boolean
  locked?:boolean
  footprint?:boolean
  id: string
  /** Immutable, non-indexed local triangles, XYZ in mm. Reuse between edits. */
  positions: Float32Array
  position: XYZ
  rotation: number
  minZ?: number
  scale: number
  mirror: boolean
}

// The corners follow the local bounding box, not the (larger) world AABB.
// No edge extraction, second mesh or wireframe over the sculpt's fine detail.
function selectionBrackets() {
  const lines: number[] = []
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) {
    lines.push(x,y,z, .78*x,y,z, x,y,z, x,.78*y,z, x,y,z, x,y,.78*z)
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3))
  const brackets = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({
    color: 0xffda8a, transparent: true, depthWrite: false, depthTest: false,
  }))
  brackets.renderOrder = 3
  return brackets
}

// Analytic 10 mm grid with 50 mm majors. Fade subpixel lines instead of
// showing moiré at grazing angles or when fitting a very large scene.
function workPlane() {
  return new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    vertexShader: `
      varying vec2 world;
      void main() {
        vec4 pos = modelMatrix * vec4(position, 1.);
        world = pos.xy;
        gl_Position = projectionMatrix * viewMatrix * pos;
      }`,
    fragmentShader: `
      varying vec2 world;
      float lines(float pitch) {
        vec2 t = world / pitch;
        vec2 w = max(fwidth(t), vec2(0.000001));
        vec2 d = abs(fract(t - .5) - .5) / w;
        vec2 ink = (1. - smoothstep(vec2(.05), vec2(.9), d))
                 * (1. - smoothstep(vec2(.14), vec2(.48), w));
        return max(ink.x, ink.y);
      }
      void main() {
        vec2 d = abs(world) / max(fwidth(world), vec2(0.000001));
        float axis = 1. - smoothstep(.2, 1., min(d.x, d.y));
        float a = max(.105 * lines(10.), .19 * lines(50.));
        gl_FragColor = vec4(mix(vec3(.68,.70,.62),vec3(.87,.72,.42),axis), max(a, axis*.34));
      }`,
  }))
}

export function createTable(
  host: HTMLElement,
  onSelect: (id: string) => void,
  onMove: (id: string, pos: XYZ,fit?:Fit, settle?:boolean) => void,
  canMove: () => boolean = () => true,
  suggest?:(id:string,pos?:XYZ)=>Fit|undefined,
  nudgesEnabled: () => boolean = () => true,
  onScale: (id: string, scale: number, position: XYZ) => void = () => {},
) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  renderer.shadowMap.autoUpdate = false
  const canvas = renderer.domElement
  canvas.style.cssText = 'display:block;width:100%;height:100%;cursor:grab;touch-action:none;background:radial-gradient(ellipse at 50% 43%,#33362d,#181b17 86%)'
  canvas.setAttribute('aria-label', '3D worktable. Drag a piece to move it, drag empty space to orbit above and below, right-drag to pan, scroll to zoom. Escape cancels a move.')
  host.append(canvas)
  const nudges = createNudges(host, onMove, () => nudgesEnabled() && canMove())

  const scene = new THREE.Scene()
  const camera = new THREE.OrthographicCamera(-160, 160, 160, -160, .1, 4000)
  camera.up.set(0, 0, 1)
  camera.position.set(540, -800, 635)
  const controls = new OrbitControls(camera, canvas)
  // Leave only a tiny margin at the poles to avoid singular orbit controls.
  controls.minPolarAngle = 0.01
  controls.maxPolarAngle = Math.PI - 0.01
  controls.screenSpacePanning = false
  controls.zoomSpeed = 1.4
  controls.rotateSpeed = .75
  const grid = workPlane()
  const shadow = new THREE.Mesh(grid.geometry, new THREE.ShadowMaterial({ opacity: .46, depthWrite: false }))
  shadow.receiveShadow = true
  shadow.renderOrder = 1
  const sky = new THREE.HemisphereLight(0xfff6eb, 0xb7ada3, 1.35)
  sky.position.set(0, 0, 1)
  const key = new THREE.DirectionalLight(0xfff4e6, 2.00)
  const rim = new THREE.DirectionalLight(0xdce8fa, 1.40)
  rim.position.set(2, 4, 2)
  key.castShadow = true
  key.shadow.mapSize.set(1024, 1024)
  key.shadow.bias = -.0003
  const brackets = selectionBrackets()
  // World-space display only: shared quad, no pick target or fit/print bounds.
  const cut = new THREE.Mesh(grid.geometry, new THREE.MeshBasicMaterial({
    color: 0xef9d30, transparent: true, opacity: .32, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  }))
  const border = new THREE.LineSegments(new THREE.EdgesGeometry(grid.geometry),
    new THREE.LineBasicMaterial({ color: 0xffb643, transparent: true, depthTest: false, depthWrite: false }))
  cut.renderOrder = 2
  border.renderOrder = 2
  cut.add(border)
  const cutBox = new THREE.Box3()
  let cutZ: number | null = null
  scene.add(grid, shadow, sky, key, key.target, rim, cut)
  const makeClay = (color: number) => new THREE.MeshStandardMaterial({
    color, roughness: .86, flatShading: true, side: THREE.DoubleSide,
  })
  const clay = makeClay(0xcfc8bc)
  const brass = makeClay(0xdfd2bb)
  const jade = makeClay(0x4fbaa7)
  const mint = makeClay(0x91ffe0)
  const ink = new THREE.LineBasicMaterial({color:0x95ffe8, depthTest:false, depthWrite:false, transparent:true})
  const disc = new THREE.BufferGeometry().setFromPoints(Array.from({length:64},(_,i)=>
    new THREE.Vector3(.5*Math.cos(i*Math.PI/32),.5*Math.sin(i*Math.PI/32),0)))
  const rectangle = new THREE.BufferGeometry().setFromPoints([[-1,-1],[1,-1],[1,1],[-1,1]]
    .map(([x,y])=>new THREE.Vector3(x*.5,y*.5,0)))
  const meshes = new Map<string, THREE.Mesh>()
  const buffers = new Map<Float32Array, THREE.BufferGeometry>()
  const palette = makeFinishPalette()
  let finishMode: Finish = 'clay'
  function surface(selected: boolean,reference=false) {
    if(reference)return selected?mint:jade
    return finishMode === 'clay' ? (selected ? brass : clay) : palette[finishMode]
  }
  const finishLabel = addFinishControl(host, mode => {
    finishMode = mode
    for (const mesh of meshes.values()) mesh.material = surface(mesh === brackets.parent,placements.get(mesh.name)?.reference)
    draw()
  })
  let disposed = false
  let frame = 0
  let width = 0
  let height = 0
  let pendingFit = true
  let span = 320
  const bench = createWorkbench(host, scene, grid, shadow, draw)

  function guide(z: number | null) {
    cutZ = z !== null && Number.isFinite(z) ? z : null
    draw()
  }

  function draw() {
    if (disposed || frame || !width || !height) return
    frame = requestAnimationFrame(() => {
      frame = 0
      const size = Math.max(camera.right, camera.top) * 28 / camera.zoom
      grid.position.set(controls.target.x, controls.target.y, -.015)
      grid.scale.set(size, size, 1)
      shadow.position.copy(grid.position)
      shadow.scale.copy(grid.scale)
      bench.update(camera, controls.target)
      const selected = brackets.parent as THREE.Mesh | null
      cut.visible = false
      if (selected && !placements.get(selected.name)?.reference && cutZ !== null) {
        selected.updateMatrixWorld()
        cutBox.copy(selected.geometry.boundingBox!).applyMatrix4(selected.matrixWorld)
        if (!cutBox.isEmpty()) {
          cutBox.getCenter(cut.position).z = cutZ
          cutBox.getSize(cut.scale)
          const margin = Math.max(cut.scale.x, cut.scale.y, 1) * .2
          cut.scale.set(cut.scale.x + margin, cut.scale.y + margin, 1)
          cut.visible = true
        }
      }
      renderer.render(scene, camera)
      const picked = selected ? placements.get(selected.name) : undefined
      nudges.draw(drag?.moved || picked?.locked || !nudgesEnabled() ? null : selected, camera, width, height, !!scaling, !picked?.group && !picked?.reference)
    })
  }
  controls.addEventListener('change', draw)
  canvas.addEventListener('webglcontextrestored', draw)

  function bounds() {
    const box = new THREE.Box3()
    for (const mesh of meshes.values()) box.expandByObject(mesh)
    if (box.isEmpty()) box.setFromCenterAndSize(new THREE.Vector3(), new THREE.Vector3(210, 160, 0))
    return box
  }

  function relight(box: THREE.Box3) {
    bench.fit(box)
    const extent = Math.max(5, box.getSize(new THREE.Vector3()).length() + Math.abs(box.min.z))
    const center = box.getCenter(key.target.position)
    key.position.set(-.78, -.65, 1.5).multiplyScalar(extent).add(center)
    const r = extent * .83
    Object.assign(key.shadow.camera, { left: -r, right: r, top: r, bottom: -r, far: 4 * extent })
    key.shadow.camera.updateProjectionMatrix()
    key.shadow.normalBias = extent * .001
    renderer.shadowMap.needsUpdate = true
  }

  function project() {
    const aspect = width / height
    const halfY = span / (2 * Math.min(aspect, 1))
    camera.top = halfY
    camera.bottom = -halfY
    camera.right = halfY * aspect
    camera.left = -camera.right
    camera.updateProjectionMatrix()
    draw()
  }

  function fit() {
    if (disposed) return
    pendingFit = !width || !height
    if (pendingFit) return
    const box = bounds()
    const direction = camera.position.clone().sub(controls.target).normalize()
    box.getCenter(controls.target)
    span = Math.max(5, box.getSize(new THREE.Vector3()).length() * 1.12)
    camera.position.copy(controls.target).addScaledVector(direction, Math.max(1000, 4 * span))
    camera.far = 2 * camera.position.distanceTo(controls.target)
    camera.zoom = 1
    controls.minZoom = .025
    controls.maxZoom = Math.max(16, span / 2)
    project()
    controls.update()
  }

  function flipView() {
    const offset = camera.position.clone().sub(controls.target)
    const radius = offset.length()
    if (!Number.isFinite(radius) || radius <= 0) return
    const azimuth = Math.atan2(offset.y, offset.x)
    const vertical = Math.max(0.35, Math.min(0.95, Math.abs(offset.z / radius))) * (offset.z >= 0 ? -1 : 1)
    const horizontal = radius * Math.sqrt(1 - vertical * vertical)
    camera.position.copy(controls.target).add(new THREE.Vector3(
      horizontal * Math.cos(azimuth), horizontal * Math.sin(azimuth), radius * vertical))
    controls.update()
    draw()
  }

  function resize() {
    width = host.clientWidth
    height = host.clientHeight
    if (!width || !height) return
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75))
    renderer.setSize(width, height, false)
    if (pendingFit) fit()
    else project()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(host)
  resize()

  const ray = new THREE.Raycaster()
  const offset = new THREE.Vector3()
  const floor = new THREE.Plane(new THREE.Vector3(0, 0, 1))
  const pointer = new THREE.Vector2()
  const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1))
  const point = new THREE.Vector3()
  let drag: {
    pointerId: number; mesh: THREE.Mesh; origin: THREE.Vector3; start: THREE.Vector3;
    x: number; y: number; moved: boolean
  } | null = null

  function aim(e: Pick<MouseEvent, 'clientX' | 'clientY'>) {
    const rect = canvas.getBoundingClientRect()
    pointer.set(2 * (e.clientX - rect.left) / rect.width - 1, 1 - 2 * (e.clientY - rect.top) / rect.height)
    camera.updateMatrixWorld()
    ray.setFromCamera(pointer, camera)
  }

  function* surfaces(){
    for(const [id,mesh] of meshes)if(!placements.get(id)?.reference)yield mesh
  }
  function dropPosition(e: DragEvent, source: PlacementBounds): XYZ | undefined {
    if (!canvas.clientWidth || !canvas.clientHeight) return
    aim(e)
    const target = !e.altKey && supportHit(ray, surfaces())?.point
    const location = target || ray.ray.intersectPlane(floor, point)
    if (!location || !location.toArray().every(Number.isFinite)) return
    return positionOnSurface(location.x, location.y, location.z, source)
  }

  function down(e: PointerEvent) {
    if (drag || scaling) { e.stopImmediatePropagation(); return }
    if (!e.isPrimary || e.button !== 0 || e.shiftKey || e.ctrlKey || e.metaKey) return
    aim(e)
    const hit = ray.intersectObjects([...meshes.values()], false)[0]
    if (!hit) return // OrbitControls handles background gestures.
    e.stopImmediatePropagation()
    e.preventDefault()
    // Leave the camera free. Reject a pick before capture or any transient move.
    if (!canMove()) return
    const mesh = hit.object as THREE.Mesh
    if(placements.get(mesh.name)?.locked){onSelect(mesh.name);return}
    drag = { pointerId: e.pointerId, mesh, origin: mesh.position.clone(), start: hit.point, x: e.clientX, y: e.clientY, moved: false }
    plane.constant = -hit.point.z
    controls.enabled = false
    canvas.setPointerCapture(e.pointerId)
    canvas.style.cursor = 'grabbing'
    onSelect(mesh.name)
  }

  const seam=new THREE.Mesh(new THREE.BoxGeometry(1,1,1),new THREE.MeshBasicMaterial({
    color:0x68ffe3,transparent:true,opacity:.8,depthWrite:false,depthTest:false
  }))
  seam.visible=false
  seam.renderOrder=100
  scene.add(seam)
  const placements=new Map<string,TablePiece>()
  function showFit(fit?:PlacementPreview){
    seam.visible=!!fit && (!fit.slide || fit.slide.point)
    if(fit){
      seam.position.fromArray(fit.center)
      if(fit.slide)seam.scale.setScalar(2.5)
      else seam.scale.set(1.5,fit.width,1)
      seam.rotation.z=fit.slide ? 0 : fit.angle*Math.PI/180
    }
    draw()
  }
  let proposal:Fit|undefined
  function follow(mesh:THREE.Mesh){
    const p=placements.get(mesh.name)
    if(!p?.group)return
    for(const [id,q] of placements)if(id!==p.id&&q.group===p.group)
      meshes.get(id)?.position.fromArray(q.position).add(mesh.position).sub(offset.fromArray(p.position))
  }
  function move(e: PointerEvent) {
    if (!drag || drag.pointerId !== e.pointerId) return
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 3) return
    aim(e)
    if (!ray.ray.intersectPlane(plane, point)) return
    drag.moved = true
    const p = drag.mesh.position
    p.copy(drag.origin).add(point).sub(drag.start)
    p.z = drag.origin.z
    const guide=placements.get(drag.mesh.name)?.reference
    proposal=e.altKey||guide?undefined:suggest?.(drag.mesh.name,p.toArray())
    if(proposal)p.fromArray(proposal.pose.position)
    drag.mesh.rotation.z=(proposal?.pose.rotation??placements.get(drag.mesh.name)!.rotation)*Math.PI/180
    follow(drag.mesh)
    showFit(proposal)
    renderer.shadowMap.needsUpdate = true
    draw()
  }

  function finish(commit: boolean, preserveHeight = false) {
    if (!drag) return
    const { mesh, origin, pointerId, moved } = drag
    drag = null
    controls.enabled = true
    canvas.style.cursor = 'grab'
    if (canvas.hasPointerCapture(pointerId)) canvas.releasePointerCapture(pointerId)
    if (!moved) return
    const fit=proposal
    proposal=undefined
    if(!placements.get(mesh.name)?.reference)suggest?.(mesh.name)
    showFit()
    if(!commit)mesh.rotation.z=(placements.get(mesh.name)?.rotation??0)*Math.PI/180
    if (!commit) mesh.position.copy(origin)
    const settle = !fit && !preserveHeight && !placements.get(mesh.name)?.group
    if(commit && settle && placements.get(mesh.name)?.reference){
      const p=mesh.position
      // A scale proxy sits on the surface under its centre, not the closest wall under the cursor.
      const below=new THREE.Raycaster(new THREE.Vector3(p.x,p.y,camera.far),new THREE.Vector3(0,0,-1))
      p.z=supportHit(below,surfaces())?.point.z??0
    }
    follow(mesh)
    relight(bounds())
    draw()
    if (commit && (fit||origin.distanceToSquared(mesh.position) > 1e-10)) onMove(mesh.name, mesh.position.toArray(),fit,settle)
  }
  function up(e: PointerEvent) {
    if (e.pointerId !== drag?.pointerId) return
    move(e)
    finish(true, e.altKey)
  }
  function cancel(e: PointerEvent) {
    if (e.pointerId === drag?.pointerId) finish(false)
  }
  let scaling: { mesh: THREE.Mesh; initial: TablePiece; id: number; x: number; y: number; scale: number } | null = null
  function scaleTarget() {
    const mesh = brackets.parent as THREE.Mesh | null
    const initial = mesh && placements.get(mesh.name)
    if (!mesh || !initial || initial.group || initial.reference || drag || !nudgesEnabled() || !canMove()) return
    return {mesh, initial}
  }
  function resizedPosition(p: TablePiece, scale: number): XYZ {
    return [p.position[0], p.position[1], p.position[2] + (p.minZ ?? 0) * (p.scale - scale)]
  }
  const scaleHandle = nudges.resize
  scaleHandle.onpointerdown = e => {
    if (!e.isPrimary || e.button !== 0 || scaling) return
    const target = scaleTarget()
    if (!target) return
    scaling = {...target, id: e.pointerId, x: e.clientX, y: e.clientY, scale: target.initial.scale}
    scaleHandle.setPointerCapture(e.pointerId)
  }
  scaleHandle.onpointermove = e => {
    const s = scaling
    if (!s || s.id !== e.pointerId) return
    const distance = (e.clientX - s.x) - (e.clientY - s.y)
    s.scale = THREE.MathUtils.clamp(s.initial.scale * 2 ** (Math.abs(distance) < 4 ? 0 : distance / 160), .01, 100)
    s.mesh.scale.set(s.initial.mirror ? -s.scale : s.scale, s.scale, s.scale)
    s.mesh.position.fromArray(resizedPosition(s.initial, s.scale))
    renderer.shadowMap.needsUpdate = true
    draw()
  }
  function finishScale(commit: boolean) {
    if (!scaling) return
    const s = scaling
    scaling = null
    if (scaleHandle.hasPointerCapture(s.id)) scaleHandle.releasePointerCapture(s.id)
    // Restore first so that an application-layer refusal never leaves a transient transform.
    const p = s.initial
    s.mesh.scale.set(p.mirror ? -p.scale : p.scale, p.scale, p.scale)
    s.mesh.position.fromArray(p.position)
    renderer.shadowMap.needsUpdate = true
    draw()
    if (commit && s.scale !== p.scale) onScale(p.id, s.scale, resizedPosition(p, s.scale))
  }
  scaleHandle.onpointerup = e => {
    if (e.pointerId !== scaling?.id) return
    scaleHandle.onpointermove?.(e)
    finishScale(true)
  }
  scaleHandle.onpointercancel = scaleHandle.onlostpointercapture = e => {
    if (e.pointerId === scaling?.id) finishScale(false)
  }
  scaleHandle.onkeydown = e => {
    const direction = ['ArrowRight', 'ArrowUp'].includes(e.key) ? 1 : ['ArrowLeft', 'ArrowDown'].includes(e.key) ? -1 : 0
    if (!direction || scaling) return
    const target = scaleTarget()
    if (!target) return
    e.preventDefault()
    const p = target.initial
    const scale = THREE.MathUtils.clamp(p.scale * (e.shiftKey ? 1.1 : 1.01) ** direction, .01, 100)
    if (scale !== p.scale) onScale(p.id, scale, resizedPosition(p, scale))
  }
  function escape(e: KeyboardEvent) { if (e.key === 'Escape') { finish(false); finishScale(false) } }
  function blur() { finish(false); finishScale(false) }
  canvas.addEventListener('pointerdown', down, true)
  canvas.addEventListener('pointermove', move)
  canvas.addEventListener('pointerup', up)
  canvas.addEventListener('pointercancel', cancel)
  canvas.addEventListener('lostpointercapture', cancel)
  window.addEventListener('keydown', escape)
  window.addEventListener('blur', blur)

  function render(pieces: TablePiece[], selected: string | null) {
    if (disposed) return
    finishScale(false)
    const wasEmpty = !meshes.size
    const ids = new Set(pieces.map(p => p.id))
    const used = new Set(pieces.map(p => p.positions))
    if (drag && (!ids.has(drag.mesh.name) || drag.mesh.name !== selected)) finish(false)
    placements.clear()
    for(const p of pieces)placements.set(p.id,p)
    brackets.removeFromParent()
    for (const [id, mesh] of meshes) if (!ids.has(id)) {
      mesh.removeFromParent()
      meshes.delete(id)
    }
    for (const [data, geometry] of buffers) if (!used.has(data)) {
      geometry.dispose()
      buffers.delete(data)
    }
    for (const p of pieces) {
      let geometry = buffers.get(p.positions)
      if (!geometry) {
        geometry = new THREE.BufferGeometry()
        geometry.setAttribute('position', new THREE.BufferAttribute(p.positions, 3))
        geometry.computeBoundingBox()
        geometry.boundingSphere = geometry.boundingBox!.getBoundingSphere(new THREE.Sphere())
        buffers.set(p.positions, geometry)
      }
      let mesh = meshes.get(p.id)
      if (!mesh) {
        mesh = new THREE.Mesh(geometry, clay)
        mesh.name = p.id
        mesh.castShadow = mesh.receiveShadow = true
        meshes.set(p.id, mesh)
        scene.add(mesh)
      }
      mesh.geometry = geometry
      mesh.material = surface(p.id === selected,p.reference)
      let trace=mesh.getObjectByName('reference-footprint') as THREE.LineLoop|undefined
      if(p.reference && p.footprint){
        const size=geometry.boundingBox!.getSize(new THREE.Vector3())
        const shape=Math.abs(size.x-size.y)<.001?disc:rectangle
        if(!trace){
          trace=new THREE.LineLoop(shape,ink)
          trace.name='reference-footprint'
          trace.renderOrder=4
          mesh.add(trace)
        }
        trace.geometry=shape
        trace.scale.set(size.x,size.y,1)
      }else trace?.removeFromParent()
      if (mesh !== drag?.mesh) mesh.position.fromArray(p.position)
      mesh.rotation.z = THREE.MathUtils.degToRad(p.rotation)
      mesh.scale.set(p.mirror ? -p.scale : p.scale, p.scale, p.scale)
      if (p.id === selected) {
        const box = geometry.boundingBox!
        box.getCenter(brackets.position)
        box.getSize(brackets.scale).multiplyScalar(.5)
        brackets.scale.addScalar(brackets.scale.length() * .024)
        mesh.add(brackets)
      }
    }
    relight(bounds())
    if (wasEmpty && meshes.size) fit()
    draw()
  }

  function dispose() {
    if (disposed) return
    disposed = true
    finish(false)
    finishScale(false)
    observer.disconnect()
    cancelAnimationFrame(frame)
    window.removeEventListener('keydown', escape)
    window.removeEventListener('blur', blur)
    canvas.removeEventListener('webglcontextrestored', draw)
    canvas.removeEventListener('pointerdown', down, true)
    canvas.removeEventListener('pointermove', move)
    canvas.removeEventListener('pointerup', up)
    canvas.removeEventListener('pointercancel', cancel)
    canvas.removeEventListener('lostpointercapture', cancel)
    controls.removeEventListener('change', draw)
    controls.dispose()
    for (const geometry of buffers.values()) geometry.dispose()
    buffers.clear()
    meshes.clear()
    seam.material.dispose()
    seam.geometry.dispose()
    bench.dispose()
    scene.clear()
    brackets.removeFromParent()
    brackets.geometry.dispose()
    brackets.material.dispose()
    grid.geometry.dispose()
    grid.material.dispose()
    cut.material.dispose()
    border.geometry.dispose()
    border.material.dispose()
    shadow.material.dispose()
    key.shadow.dispose()
    clay.dispose()
    brass.dispose()
    jade.dispose()
    mint.dispose()
    ink.dispose()
    disc.dispose()
    rectangle.dispose()
    nudges.dispose()
    finishLabel.remove()
    palette.dispose()
    renderer.dispose()
    canvas.remove()
  }

  return { render, fit, showFit, flipView, dispose, guide, dropPosition, cancelDrag: () => { finish(false); finishScale(false) } }
}
