import { Canvas, useThree } from '@react-three/fiber'
import { OrbitControls, Line } from '@react-three/drei'
import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react'
import * as T from 'three'
import {
  Box,
  Scan,
  Plus,
  Minus,
  Grid2X2,
  Mouse,
  ChevronDown,
} from 'lucide-react'
import { geometryFor, materialFor } from './rendering'
import { anchors, footprint, referenceSpot } from '../editor/placement'
import {
  BED_MM,
  LIBRARY,
  zoneLabels,
  type Tile,
  type Anchor,
  type Kind,
} from '../geometry/profile'
import type { MeshData } from '../geometry/buildTile'
interface Props {
  tile: Tile
  mesh?: MeshData
  library?: Record<Kind, MeshData>
  armed: Kind | null
  selected: string | null
  scale: boolean
  ready: boolean
  onPlace: (p: Anchor, k: Kind) => void
  onSelect: (id: string | null) => void
}
type Cmd = { type: 'fit' | 'plus' | 'minus' | 'top' | 'iso'; id: number }
function Figure() {
  return (
    <group>
      <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0, 1]}>
        <cylinderGeometry args={[16, 16, 2, 48]} />
        <meshStandardMaterial color="#487770" />
      </mesh>
      <group rotation={[Math.PI / 2, 0, 0]} position={[0, 0, 2]}>
        <mesh position={[0, 21, 0]}>
          <capsuleGeometry args={[4.7, 5, 5, 12]} />
          <meshStandardMaterial color="#87aea1" />
        </mesh>
        <mesh position={[0, 29.5, 0]}>
          <sphereGeometry args={[3.8, 12, 10]} />
          <meshStandardMaterial color="#c2d8bf" />
        </mesh>
        {[-1, 1].map((s) => (
          <group key={s}>
            <mesh position={[s * 2.5, 8, 0]} rotation={[0, 0, -s * 0.09]}>
              <capsuleGeometry args={[2, 11, 4, 8]} />
              <meshStandardMaterial color="#87aea1" />
            </mesh>
            <mesh position={[s * 5.7, 18, 0]} rotation={[0, 0, s * 0.15]}>
              <capsuleGeometry args={[1.6, 7, 4, 8]} />
              <meshStandardMaterial color="#87aea1" />
            </mesh>
          </group>
        ))}
      </group>
    </group>
  )
}
function Model({
  data,
  selected,
  meshRef,
}: {
  data: MeshData
  selected?: string | null
  meshRef?: React.RefObject<T.Mesh | null>
}) {
  const g = useMemo(() => geometryFor(data), [data])
  const mats = useMemo(
    () =>
      data.groups.map((p) =>
        materialFor(p.finish, !!selected && selected === p.owner),
      ),
    [data, selected],
  )
  useEffect(() => () => g.dispose(), [g])
  useEffect(() => () => mats.forEach((m) => m.dispose()), [mats])
  return (
    <mesh
      ref={meshRef}
      geometry={g}
      material={mats}
      castShadow
      receiveShadow
      dispose={null}
    />
  )
}
function Bed({ grid }: { grid: boolean }) {
  const geo = useMemo(() => {
    const pos: number[] = []
    for (let i = -128; i <= 128; i += 8)
      pos.push(i, 0, -128, i, 0, 128, -128, 0, i, 128, 0, i)
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
    return g
  }, [])
  return (
    <group position={[0, -0.3, 0]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[BED_MM, BED_MM]} />
        <meshStandardMaterial color="#343c37" roughness={1} />
      </mesh>
      {grid && (
        <lineSegments geometry={geo} position={[0, 0.06, 0]}>
          <lineBasicMaterial color="#576158" transparent opacity={0.64} />
        </lineSegments>
      )}
      <Line
        points={[
          [-128, 0.1, -128],
          [128, 0.1, -128],
          [128, 0.1, 128],
          [-128, 0.1, 128],
          [-128, 0.1, -128],
        ]}
        color="#858c75"
        lineWidth={1}
      />
    </group>
  )
}
function Scene(
  p: Props & {
    cmd: Cmd
    grid: boolean
    hover: Anchor | null
    setHover: (p: Anchor | null) => void
  },
) {
  const { camera, gl, size, invalidate } = useThree(),
    controls = useRef<ComponentRef<typeof OrbitControls>>(null),
    surface = useRef<T.Mesh>(null)
  const spots = useMemo(
    () => (p.armed ? anchors(p.tile, p.armed) : []),
    [p.armed, p.tile],
  )
  const ref = useMemo(
    () => (p.scale ? referenceSpot(p.tile) : null),
    [p.scale, p.tile],
  )
  const rz = (p.tile.turn * Math.PI) / 2
  useEffect(() => {
    const cam = camera as T.OrthographicCamera,
      ctrl = controls.current
    if (!ctrl) return
    if (['fit', 'iso', 'top'].includes(p.cmd.type)) {
      const top = p.cmd.type === 'top'
      ctrl.target.set(0, 14, 0)
      cam.position.set(
        ...((top ? [0, 450, 0.01] : [195, 203, 155]) as [
          number,
          number,
          number,
        ]),
      )
      cam.zoom = Math.max(
        0.5,
        Math.min(
          size.width / (p.tile.size * 1.88),
          size.height / (p.tile.size * 1.94),
        ),
      )
      cam.updateProjectionMatrix()
    } else {
      cam.zoom = T.MathUtils.clamp(
        cam.zoom * (p.cmd.type === 'plus' ? 1.22 : 1 / 1.22),
        0.45,
        12,
      )
      cam.updateProjectionMatrix()
    }
    ctrl.update()
    invalidate()
  }, [p.cmd, size.width, size.height, camera, invalidate, p.tile.size])
  useEffect(() => {
    const el = gl.domElement,
      ray = new T.Raycaster()
    let down = [0, 0]
    const pick = (e: MouseEvent | DragEvent) => {
      if (!surface.current) return null
      const r = el.getBoundingClientRect()
      ray.setFromCamera(
        new T.Vector2(
          ((e.clientX - r.left) / r.width) * 2 - 1,
          1 - ((e.clientY - r.top) / r.height) * 2,
        ),
        camera,
      )
      return ray.intersectObject(surface.current, false)[0] ?? null
    }
    const nearest = (hit: T.Intersection | null) => {
      if (!hit || !spots.length) return null
      const point = surface
        .current!.worldToLocal(hit.point.clone())
        .applyAxisAngle(new T.Vector3(0, 0, 1), -rz)
      let dist = Infinity,
        result: Anchor | null = null
      for (const s of spots) {
        const d =
          (s.x - point.x) ** 2 +
          (s.y - point.y) ** 2 +
          (s.z +
            (s.zone === 'TRENCH_WALL' ? p.tile.height / 2 : 0) -
            point.z) **
            2
        if (d < dist) {
          dist = d
          result = s
        }
      }
      return result
    }
    const move = (e: MouseEvent) => {
      if (p.armed) p.setHover(nearest(pick(e)))
    }
    const drag = (e: DragEvent) => {
      if (p.armed) {
        e.preventDefault()
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
        move(e)
      }
    }
    const drop = (e: DragEvent) => {
      e.preventDefault()
      const a = nearest(pick(e))
      if (a && p.armed) p.onPlace(a, p.armed)
    }
    const start = (e: PointerEvent) => {
      down = [e.clientX, e.clientY]
    }
    const click = (e: MouseEvent) => {
      if (Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return
      const hit = pick(e)
      if (p.armed) {
        const a = nearest(hit)
        if (a) p.onPlace(a, p.armed)
      } else
        p.onSelect(
          hit
            ? (p.mesh?.groups[hit.face?.materialIndex ?? 0]?.owner ?? null)
            : null,
        )
    }
    const leave = () => p.setHover(null)
    el.addEventListener('pointerdown', start)
    el.addEventListener('click', click)
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerleave', leave)
    el.addEventListener('dragover', drag)
    el.addEventListener('drop', drop)
    return () => {
      el.removeEventListener('pointerdown', start)
      el.removeEventListener('click', click)
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerleave', leave)
      el.removeEventListener('dragover', drag)
      el.removeEventListener('drop', drop)
    }
  }, [
    p.armed,
    p.onPlace,
    p.onSelect,
    p.mesh,
    spots,
    rz,
    camera,
    gl,
    p.tile.height,
    p.setHover,
  ])
  const marks = useMemo(() => {
    const coords: number[] = []
    spots.forEach((s, i) => {
      if (i % 3 === 0 || s.zone === 'TRENCH_WALL')
        coords.push(
          s.x,
          s.y,
          s.z + (s.zone === 'TRENCH_WALL' ? p.tile.height / 2 : 0.35),
        )
    })
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(coords, 3))
    return g
  }, [spots, p.tile.height])
  const outline = p.hover && p.armed ? footprint(p.hover, p.armed) : null
  return (
    <>
      <color attach="background" args={['#272e2b']} />
      <ambientLight intensity={0.8} />
      <hemisphereLight args={['#fff3df', '#726a59', 1.15]} />
      <directionalLight
        position={[-80, 190, 90]}
        intensity={2.5}
        castShadow
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-left={-140}
        shadow-camera-right={140}
        shadow-camera-top={140}
        shadow-camera-bottom={-140}
        shadow-normalBias={0.12}
      />
      <Bed grid={p.grid} />
      <group rotation={[-Math.PI / 2, 0, 0]}>
        {p.mesh && (
          <Model data={p.mesh} selected={p.selected} meshRef={surface} />
        )}
        <group rotation={[0, 0, rz]}>
          {p.armed && (
            <points geometry={marks}>
              <pointsMaterial
                color="#dfef78"
                size={3.2}
                sizeAttenuation={false}
                depthTest={false}
              />
            </points>
          )}
          {p.hover && p.armed && p.library && (
            <group
              position={[p.hover.x, p.hover.y, p.hover.z]}
              rotation={[0, 0, (p.hover.q * Math.PI) / 2]}
              scale={[1, 1, p.armed === 'ladder' ? p.tile.height / 36 : 1]}
            >
              <Model data={p.library[p.armed]} />
            </group>
          )}
          {outline && p.hover && (
            <Line
              points={[
                [outline.x0, outline.y0, p.hover.z + 1],
                [outline.x1, outline.y0, p.hover.z + 1],
                [outline.x1, outline.y1, p.hover.z + 1],
                [outline.x0, outline.y1, p.hover.z + 1],
                [outline.x0, outline.y0, p.hover.z + 1],
              ]}
              color="#d6f176"
              depthTest={false}
            />
          )}
          {ref && (
            <group position={[ref.x, ref.y, ref.z]}>
              <Figure />
            </group>
          )}
        </group>
      </group>
      <OrbitControls
        ref={controls}
        makeDefault
        enableDamping={false}
        minZoom={0.45}
        maxZoom={12}
        maxPolarAngle={Math.PI * 0.48}
      />
    </>
  )
}
export function Workspace(p: Props) {
  const [cmd, setCmd] = useState<Cmd>({ type: 'iso', id: 0 }),
    [grid, setGrid] = useState(true),
    [hover, setHover] = useState<Anchor | null>(null),
    [view, setView] = useState('iso')
  useEffect(() => setHover(null), [p.armed, p.tile])
  const act = (type: Cmd['type']) => setCmd((s) => ({ type, id: s.id + 1 }))
  const title = p.tile.shape === 'Straight' ? 'Straight trench' : p.tile.shape
  const noSpace = useMemo(
    () => p.armed && anchors(p.tile, p.armed).length === 0,
    [p.armed, p.tile],
  )
  const refMissing = useMemo(
    () => p.scale && !referenceSpot(p.tile),
    [p.scale, p.tile],
  )
  return (
    <section
      className={'viewport ' + (p.armed ? 'placing' : '')}
      aria-label="3D tile workspace"
    >
      <div className="scene">
        <Canvas
          orthographic
          shadows
          frameloop="demand"
          dpr={[1, 1.75]}
          camera={{ position: [195, 203, 155], near: 0.1, far: 1500 }}
          gl={{ antialias: true }}
          fallback={<p>Enable WebGL to view the 3D tile.</p>}
        >
          <Scene
            {...p}
            cmd={cmd}
            grid={grid}
            hover={hover}
            setHover={setHover}
          />
        </Canvas>
      </div>
      <div className="canvas-head">
        <div>
          <div className="eyebrow">
            <i className="live-dot" /> LIVE VIEWPORT
          </div>
          <h1>{title}</h1>
        </div>
        <label className="view-select">
          <Box size={15} />
          <select
            aria-label="Camera view"
            value={view}
            onChange={(e) => {
              setView(e.target.value)
              act(e.target.value as 'iso' | 'top')
            }}
          >
            <option value="iso">Isometric</option>
            <option value="top">Top view</option>
          </select>
          <ChevronDown size={12} />
        </label>
      </div>
      <div className="bed-label">
        <Grid2X2 size={13} />
        256 × 256 mm bed
      </div>
      {(p.armed || refMissing) && (
        <div className="place-hint">
          {p.armed
            ? noSpace
              ? 'No space for this prop. Try another feature or tile.'
              : hover
                ? 'Place on ' + zoneLabels[hover.zone].toLowerCase()
                : 'Click a highlighted area to place ' +
                  LIBRARY[p.armed].label.toLowerCase()
            : 'No clear 32 mm spot on this tile.'}
        </div>
      )}
      <div className="canvas-bottom">
        <div className="orbit-tip">
          <Mouse size={15} />
          <span>Drag to orbit</span>
          <span className="sep">/</span>
          <span>Scroll to zoom</span>
        </div>
        <div className="view-tools">
          <button
            title="Zoom out"
            aria-label="Zoom out"
            onClick={() => act('minus')}
          >
            <Minus />
          </button>
          <button
            title="Zoom in"
            aria-label="Zoom in"
            onClick={() => act('plus')}
          >
            <Plus />
          </button>
          <b />
          <button
            title="Fit tile"
            aria-label="Fit tile"
            onClick={() => {
              setView('iso')
              act('fit')
            }}
          >
            <Scan />
          </button>
          <button
            className={grid ? 'active' : ''}
            title="Toggle bed grid"
            aria-label="Toggle bed grid"
            aria-pressed={grid}
            onClick={() => setGrid(!grid)}
          >
            <Grid2X2 />
          </button>
        </div>
      </div>
    </section>
  )
}
