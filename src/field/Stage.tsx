import { useLayoutEffect, useRef } from 'react'
import * as T from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { snap, type Field, type Preview, type Item } from './model'

type Props = {
  field: Field
  selection: string[]
  previews: Map<string, Preview>
  busy: boolean
  onMove: (ids: string[], dx: number, dy: number) => void
  onSelect: (ids: string[]) => void
  onDrop: (data: DataTransfer, x: number, y: number) => void
  drawing: boolean
  onLine: (from: number[], to: number[]) => void
  view: { mode: 'top' | 'iso' | 'focus' }
}
function setup(el: HTMLDivElement, current: { current: Props }) {
  const gl = new T.WebGLRenderer({ antialias: true })
  gl.setPixelRatio(Math.min(devicePixelRatio, 1.75))
  el.appendChild(gl.domElement)
  const canvas = gl.domElement,
    scene = new T.Scene()
  scene.background = new T.Color(0x182021)
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 250000)
  camera.position.set(500, 1100, 820)
  const controls = new OrbitControls(camera, canvas)
  controls.screenSpacePanning = false
  controls.maxPolarAngle = 1.54
  controls.minZoom = 0.02
  controls.maxZoom = 200
  controls.zoomToCursor = true
  const draw = () => gl.render(scene, camera)
  controls.addEventListener('change', draw)
  const light = new T.DirectionalLight(0xffedd2, 2.45)
  light.position.set(-0.55, 1, 0.65)
  const rim = new T.DirectionalLight(0xbad9ff, 1.1)
  rim.position.set(1, 0.5, -0.65)
  scene.add(light, rim, new T.HemisphereLight(0xfaffff, 0xb6a696, 1.28))
  const base = new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial({ color: 0x283433 }))
  base.rotation.x = -Math.PI / 2
  base.position.y = -0.15
  const grid = new T.LineSegments(
    new T.BufferGeometry(),
    new T.LineBasicMaterial({ vertexColors: true }),
  )
  grid.position.y = -0.06
  scene.add(base, grid)
  const material = new T.MeshStandardMaterial({
    flatShading: true,
    roughness: 0.94,
    side: T.DoubleSide,
  })
  const batches = new Map<string, { mesh: T.InstancedMesh; items: Item[] }>()
  let priorGrid = '',
    lastView: Props['view'] | undefined
  const tmp = new T.Object3D(),
    color = new T.Color()
  const ray = new T.Raycaster(),
    floor = new T.Plane(new T.Vector3(0, 1, 0), 0)
  function project(e: MouseEvent) {
    const r = canvas.getBoundingClientRect()
    ray.setFromCamera(
      new T.Vector2(
        ((e.clientX - r.left) * 2) / r.width - 1,
        1 - ((e.clientY - r.top) * 2) / r.height,
      ),
      camera,
    )
    return ray.ray.intersectPlane(floor, new T.Vector3())
  }
  const guide = new T.Line(
    new T.BufferGeometry(),
    new T.LineBasicMaterial({ color: 0xffc374, depthTest: false }),
  )
  guide.renderOrder = 10
  guide.visible = false
  guide.frustumCulled = false
  scene.add(guide)
  let start: { xy: number[]; pointer: number } | undefined
  const snapped = (v: T.Vector3) => [
    snap(v.x, current.current.field.grid),
    snap(-v.z, current.current.field.grid),
  ]
  let drag:
    { x: number; y: number; ids: string[]; dx: number; dy: number; pointer: number } | undefined
  function refresh() {
    const { field: f, selection, previews, view } = current.current
    const key = [f.width, f.height, f.grid].join()
    if (key !== priorGrid) {
      base.scale.set(f.width, f.height, 1)
      const lines: number[] = [],
        colors: number[] = []
      const line = (x: number, z: number, u: number, v: number, hex: number) => {
        lines.push(x, 0, z, u, 0, v)
        color.set(hex)
        colors.push(...color.toArray(), ...color.toArray())
      }
      const a = f.width / 2,
        b = f.height / 2
      for (const k of [-1, 1]) {
        line(k * a, -b, k * a, b, 0x83a39a)
        line(-a, k * b, a, k * b, 0x83a39a)
      }
      const step = f.grid ? f.grid * Math.max(1, Math.ceil(Math.max(a, b) / f.grid / 90)) : 0
      if (step)
        for (let i = 0; i <= Math.max(a, b) / step; i++) {
          const c = i === 0 ? 0x5b7772 : i % 5 === 0 ? 0x465953 : 0x344340
          for (const k of [-1, 1]) {
            const t = k * i * step
            if (Math.abs(t) < a) line(t, -b, t, b, c)
            if (Math.abs(t) < b) line(-a, t, a, t, c)
          }
        }
      grid.geometry.dispose()
      grid.geometry = new T.BufferGeometry()
      grid.geometry.setAttribute('position', new T.Float32BufferAttribute(lines, 3))
      grid.geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
      priorGrid = key
    }
    const groups = new Map<string, Item[]>()
    for (const item of f.items) {
      if (!groups.has(item.asset)) groups.set(item.asset, [])
      groups.get(item.asset)!.push(item)
    }
    for (const [id, { mesh }] of batches)
      if (!groups.has(id) || groups.get(id)!.length > mesh.instanceMatrix.count) {
        scene.remove(mesh)
        mesh.geometry.dispose()
        mesh.dispose()
        batches.delete(id)
      }
    const chosen = new Set(selection)
    for (const [id, items] of groups) {
      const data = previews.get(id)
      if (!data) continue
      if (!batches.has(id)) {
        const g = new T.BufferGeometry()
        g.setAttribute('position', new T.BufferAttribute(data.positions.slice(), 3))
        g.setIndex(new T.BufferAttribute(data.indices, 1))
        g.rotateX(-Math.PI / 2)
        const mesh = new T.InstancedMesh(g, material, Math.max(8, items.length))
        mesh.name = id
        scene.add(mesh)
        batches.set(id, { mesh, items })
      }
      const group = batches.get(id)!
      group.items = items
      const mesh = group.mesh
      mesh.count = items.length
      const tint = [0xc6ac81, 0xa2b4ac, 0x9ea180, 0xd1bda0, 0xc0926b][
        parseInt(id.slice(-4), 16) % 5
      ]
      items.forEach((n, i) => {
        const moving = drag?.ids.includes(n.id)
        tmp.position.set(n.x + (moving ? drag!.dx : 0), n.z, -n.y - (moving ? drag!.dy : 0))
        tmp.rotation.set(0, (n.angle * Math.PI) / 180, 0)
        tmp.scale.setScalar(n.scale)
        tmp.updateMatrix()
        mesh.setMatrixAt(i, tmp.matrix)
        mesh.setColorAt(i, color.set(chosen.has(n.id) ? 0xffac52 : tint))
      })
      mesh.instanceMatrix.needsUpdate = true
      mesh.instanceColor!.needsUpdate = true
      mesh.computeBoundingSphere()
    }
    if (lastView !== view) {
      const target = new T.Vector3()
      let width = f.width,
        height = f.height
      if (view.mode === 'focus' && chosen.size) {
        const box = new T.Box3()
        for (const { mesh, items } of batches.values()) {
          mesh.geometry.computeBoundingBox()
          items.forEach((n, i) => {
            if (chosen.has(n.id)) {
              mesh.getMatrixAt(i, tmp.matrix)
              box.union(mesh.geometry.boundingBox!.clone().applyMatrix4(tmp.matrix))
            }
          })
        }
        if (!box.isEmpty()) {
          box.getCenter(target)
          height = width = Math.max(1, box.getSize(new T.Vector3()).length())
        }
      }
      // Fit the actual height of scenic placements as well as the board.
      if (view.mode === 'iso' && batches.size) {
        const box = new T.Box3(
          new T.Vector3(-width / 2, 0, -height / 2),
          new T.Vector3(width / 2, 0, height / 2),
        )
        for (const { mesh, items } of batches.values()) {
          if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox()
          items.forEach((_, i) => {
            mesh.getMatrixAt(i, tmp.matrix)
            box.union(mesh.geometry.boundingBox!.clone().applyMatrix4(tmp.matrix))
          })
        }
        box.getCenter(target)
        const size = box.getSize(new T.Vector3())
        width = size.x
        height = size.z + size.y * 0.7
      }
      controls.target.copy(target)
      camera.position
        .copy(view.mode === 'top' ? new T.Vector3(0, 1, 0.00001) : new T.Vector3(0.48, 1, 0.85))
        .normalize()
        .multiplyScalar(50000)
        .add(target)
      camera.zoom =
        Math.min(
          el.clientWidth / (width + (view.mode === 'top' ? 0 : height * 0.36)),
          el.clientHeight / (height + (view.mode === 'top' ? 0 : width * 0.2)),
        ) * 0.88
      camera.updateProjectionMatrix()
      controls.update()
      lastView = view
    }
    draw()
  }
  function down(e: PointerEvent) {
    const p = current.current
    if (p.busy || e.button !== 0 || e.altKey || drag) return
    const v = project(e)
    if (!v) return
    if (p.drawing) {
      e.stopImmediatePropagation()
      start = { xy: snapped(v), pointer: e.pointerId }
      controls.enabled = false
      canvas.setPointerCapture(e.pointerId)
      return
    }
    const hit = ray.intersectObjects(
      [...batches.values()].map((g) => g.mesh),
      false,
    )[0]
    if (!hit || hit.instanceId === undefined) {
      if (!e.shiftKey) p.onSelect([])
      return
    }
    e.stopImmediatePropagation()
    const id = batches.get(hit.object.name)!.items[hit.instanceId].id
    const prior = p.selection,
      has = prior.includes(id)
    const ids = e.shiftKey
      ? has
        ? prior.filter((k) => k !== id)
        : [...prior, id]
      : has
        ? prior
        : [id]
    p.onSelect(ids)
    if (ids.includes(id)) {
      drag = { x: v.x, y: -v.z, ids, dx: 0, dy: 0, pointer: e.pointerId }
      controls.enabled = false
      canvas.setPointerCapture(e.pointerId)
    }
  }
  function move(e: PointerEvent) {
    if (start && start.pointer === e.pointerId) {
      const v = project(e)
      if (!v) return
      const [x, y] = snapped(v),
        [a, b] = start.xy
      guide.geometry.setFromPoints([new T.Vector3(a, 1, -b), new T.Vector3(x, 1, -y)])
      guide.visible = true
      draw()
      return
    }
    if (!drag || e.pointerId !== drag.pointer) return
    const v = project(e)
    if (!v) return
    const pitch = e.altKey ? 0 : current.current.field.grid
    drag.dx = snap(v.x - drag.x, pitch)
    drag.dy = snap(-v.z - drag.y, pitch)
    refresh()
  }
  function finish(e: PointerEvent) {
    if (start && start.pointer === e.pointerId) {
      const xy = start.xy,
        v = project(e)
      start = undefined
      guide.visible = false
      controls.enabled = true
      draw()
      if (e.type === 'pointerup' && v && current.current.drawing)
        current.current.onLine(xy, snapped(v))
      return
    }
    if (!drag || drag.pointer !== e.pointerId) return
    const { ids, dx, dy } = drag
    drag = undefined
    controls.enabled = true
    if (e.type === 'pointerup' && (dx || dy)) current.current.onMove(ids, dx, dy)
    else refresh()
  }
  function drop(e: DragEvent) {
    e.preventDefault()
    const v = project(e)
    if (v && e.dataTransfer && !current.current.busy)
      current.current.onDrop(e.dataTransfer, v.x, -v.z)
  }
  const resize = () => {
    const w = el.clientWidth,
      h = el.clientHeight
    if (!w || !h) return
    gl.setSize(w, h)
    camera.left = -w / 2
    camera.right = w / 2
    camera.top = h / 2
    camera.bottom = -h / 2
    camera.updateProjectionMatrix()
    draw()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(el)
  resize()
  canvas.addEventListener('pointerdown', down, true)
  canvas.addEventListener('pointermove', move)
  canvas.addEventListener('pointerup', finish)
  canvas.addEventListener('pointercancel', finish)
  canvas.addEventListener('lostpointercapture', finish)
  canvas.addEventListener('drop', drop)
  return {
    refresh,
    dispose() {
      observer.disconnect()
      controls.dispose()
      for (const { mesh } of batches.values()) {
        mesh.geometry.dispose()
        mesh.dispose()
      }
      guide.geometry.dispose()
      guide.material.dispose()
      material.dispose()
      base.geometry.dispose()
      base.material.dispose()
      grid.geometry.dispose()
      grid.material.dispose()
      gl.dispose()
      canvas.remove()
    },
  }
}
export function Stage(props: Props) {
  const ref = useRef<HTMLDivElement>(null),
    current = useRef(props),
    stage = useRef<ReturnType<typeof setup> | null>(null)
  useLayoutEffect(() => {
    const s = (stage.current = setup(ref.current!, current))
    return () => s.dispose()
  }, [])
  useLayoutEffect(() => {
    current.current = props
    stage.current?.refresh()
  })
  return <div className="stage" ref={ref} onDragOver={(e) => e.preventDefault()} />
}
