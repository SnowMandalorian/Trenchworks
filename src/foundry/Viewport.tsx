import { useEffect, useRef } from 'react'
import * as T from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type { Mesh } from './mesh'

export function Viewport({ meshes, reset }: { meshes: Mesh[]; reset: number }) {
  const host = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const div = host.current!
    if (!meshes.length) return
    const renderer = new T.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true })
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = T.PCFSoftShadowMap
    renderer.setPixelRatio(Math.min(2, devicePixelRatio))
    div.appendChild(renderer.domElement)
    const scene = new T.Scene(),
      camera = new T.PerspectiveCamera(32, 1, 0.01, 10000)
    const controls = new OrbitControls(camera, renderer.domElement)
    const models = new T.Group()
    const palette: Record<string, string> = {
      earth: '#ab9070',
      wood: '#805e46',
      metal: '#827a70',
      canvas: '#b29765',
      crate: '#c18955',
      concrete: '#a69e90',
      clay: '#ceac80',
    }
    const materials = Object.values(palette).map(
      (color) =>
        new T.MeshStandardMaterial({ color, roughness: 0.94, flatShading: true, side: T.DoubleSide }),
    )
    const geometries: T.BufferGeometry[] = []
    for (const m of meshes) {
      const g = new T.BufferGeometry()
      geometries.push(g)
      g.setAttribute('position', new T.BufferAttribute(m.positions, 3))
      g.setIndex(new T.BufferAttribute(m.indices, 1))
      for (const group of m.groups)
        g.addGroup(group.start, group.count, Object.keys(palette).indexOf(group.finish))
      const obj = new T.Mesh(g, m.groups.length ? materials : materials.at(-1))
      obj.rotation.x = -Math.PI / 2
      obj.receiveShadow = obj.castShadow = true
      models.add(obj)
    }
    const box = new T.Box3().setFromObject(models),
      size = box.getSize(new T.Vector3())
    const span = Math.max(size.length(), 1e-5)
    models.position.copy(box.getCenter(new T.Vector3())).negate()
    scene.add(models, new T.HemisphereLight(0xfff6e4, 0xb1c6da, 1.48))
    const sun = new T.DirectionalLight(0xffe7c6, 2.75)
    sun.position.set(-0.62, 1, 0.53).multiplyScalar(span)
    sun.castShadow = true
    Object.assign(sun.shadow.camera, {
      left: -span * 0.62,
      right: span * 0.62,
      top: span * 0.62,
      bottom: -span * 0.62,
      near: 0.001 * span,
      far: 3 * span,
    })
    sun.shadow.camera.updateProjectionMatrix()
    sun.shadow.mapSize.set(2048, 2048)
    sun.shadow.normalBias = span * 0.0005
    sun.shadow.bias = -0.00008
    const rim = new T.DirectionalLight(0xc3deff, 1.4)
    rim.position.set(0.2, 0.6, -1)
    scene.add(sun, rim)
    const grid = new T.GridHelper(span * 3, 60, 0x75817e, 0x697571)
    grid.position.y = -size.y / 2 - 0.001 * span
    grid.material.transparent = true
    grid.material.opacity = 0.18
    const shadow = new T.Mesh(
      new T.PlaneGeometry(span * 4, span * 4),
      new T.ShadowMaterial({ opacity: 0.43 }),
    )
    shadow.rotation.x = -Math.PI / 2
    shadow.position.y = grid.position.y
    shadow.receiveShadow = true
    scene.add(grid, shadow)
    camera.position.set(0.86, 0.94, 1.22).normalize()
    camera.near = span / 500
    camera.far = span * 100
    const draw = () => renderer.render(scene, camera)
    const resize = () => {
      const { clientWidth: w, clientHeight: h } = div
      if (!w || !h) return
      renderer.setSize(w, h)
      camera.aspect = w / h
      camera.position.setLength((span * 1.99) / Math.min(1, camera.aspect))
      camera.updateProjectionMatrix()
      controls.update()
      draw()
    }
    const observer = new ResizeObserver(resize)
    observer.observe(div)
    controls.addEventListener('change', draw)
    resize()
    return () => {
      observer.disconnect()
      controls.dispose()
      materials.forEach((m) => m.dispose())
      geometries.forEach((g) => g.dispose())
      grid.dispose()
      shadow.geometry.dispose()
      shadow.material.dispose()
      sun.shadow.dispose()
      renderer.dispose()
      renderer.domElement.remove()
    }
  }, [meshes, reset])
  return <div className="viewport" ref={host} />
}
