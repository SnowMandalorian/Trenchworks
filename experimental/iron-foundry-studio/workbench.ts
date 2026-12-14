import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'

type Surface = 'wood' | 'wood-grid' | 'grid'
const STRIP = 72 // mm; a full board sits at the origin.
const THICKNESS = 52

// Resize on edits only, never on pan/zoom. Quantize to whole boards so the
// finish stays put when the scene grows. Never use this for placement or fit.
export function benchSize(box: THREE.Box3) {
  const reach = (lo: number, hi: number) => box.isEmpty() ? 0 : Math.max(Math.abs(lo), Math.abs(hi)) + 100
  return {
    width: 2 * STRIP * Math.max(10, Math.ceil(reach(box.min.x, box.max.x) / STRIP)),
    depth: STRIP * (1 + 2 * Math.max(5, Math.ceil(reach(box.min.y, box.max.y) / STRIP - .5))),
  }
}

export function surfaceLayers(mode: Surface, eyeZ: number, targetZ: number) {
  // Orthographic rays can point up even with the eye still a little above z=0.
  const above = eyeZ > Math.max(0, targetZ)
  return { wood: above && mode !== 'grid', grid: above && mode !== 'wood', shadow: above }
}

// One mipmapped, deterministic RG tile for the entire work surface. R supplies
// wood fibres at several scales. G is a sparse field of knife and sanding marks.
function grainTile() {
  const n = 512
  const texels = new Uint8Array(n * n * 2)
  let seed = 0x7159ce
  function rand() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  for (let i = 0; i < texels.length; i += 2) texels[i] = rand() * 256
  for (let i = 0; i < 134; i++) {
    const x = rand() * n, y = rand() * n, angle = rand() * Math.PI
    const dx = Math.cos(angle), dy = Math.sin(angle)
    const len = 4 + 164 * rand() ** 4
    for (let t = 0; t < len; t++) {
      const u = Math.round(x + t * dx + n) % n, v = Math.round(y + t * dy + n) % n
      texels[2 * (v * n + u) + 1] = 244 * Math.sin(t / len * Math.PI) * (.5 + .5 * rand())
    }
  }
  const texture = new THREE.DataTexture(texels, n, n, THREE.RGFormat)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.magFilter = THREE.LinearFilter
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.needsUpdate = true
  return texture
}

function worktopMaterial(grain: THREE.DataTexture) {
  return new THREE.ShaderMaterial({
    // Render first without writing depth: a piece placed below Z=0 for a
    // partial embed must never become invisible or unselectable behind wood.
    depthWrite: false,
    uniforms: { grain: { value: grain }, pitch: { value: STRIP } },
    vertexShader: `
      varying vec3 surface, facing;
      void main(){
        surface = (modelMatrix * vec4(position,1.)).xyz;
        facing = normal;
        gl_Position = projectionMatrix * viewMatrix * vec4(surface,1.);
      }`,
    fragmentShader: `
      uniform sampler2D grain;
      uniform float pitch;
      varying vec3 surface, facing;

      float fibre(vec2 mm, float x, float y){
        return texture2D(grain, mm / (512. * vec2(x,y))).r - .5;
      }
      void main(){
        vec3 n = normalize(facing);
        vec3 p = surface;
        float plank = floor(p.y / pitch + .5);
        float seed = fract(sin(82.61 * plank + 1.61) * 371.49);
        float y = p.y - pitch * plank;
        vec2 uv = vec2(p.x + seed * 1700., y + 140. * seed + p.z * .4);
        // Long, slightly bowed growth rings wrap around occasional knots.
        vec2 knot = vec2((mod(uv.x, 470.) - 235.) * .52, y + 32. * seed - 16.);
        float r = length(knot);
        float bend = sin(uv.x * .014 + seed * 42.) * 2.6
                   + 3.7 * fibre(uv, 56., 17.) + .48 * fibre(uv, 9., 4.);
        uv.y += bend + knot.y * exp(-.011 * r * r) * 1.65;
        float stain = fibre(uv, 76., 7.) + .58 * fibre(uv, 21., 3.);
        float rings = uv.y * 1.87 + 2.4 * stain;
        float band = pow(.5 + .5 * sin(rings), 5.) * (1. - smoothstep(.7, 3., fwidth(rings)));
        float tone = .98 + .21 * (seed - .5) + .17 * stain - .068 * band
                   + .19 * fibre(uv, 13., .57) + .25 * fibre(uv, 3.7, .18)
                   + .23 * fibre(p.xy, .37, .37);
        tone -= .37 * (1. - smoothstep(.9, 2.2 + 2.5 * seed, r + stain));
        float seam = pitch * .5 - abs(y);
        float aa = max(fwidth(p.y), .06);
        float joint = 1. - smoothstep(.0, .34 + aa * .5, seam);
        float lip = 1. - smoothstep(.0, .32 + aa * .5, abs(seam - .6));
        tone += (.11 * lip - .49 * joint) / max(1., 1.3 * aa);

        // Dark end grain, satin edge, warm pool of light from the work lamp.
        float top = max(n.z, 0.);
        float light = .6 + .4 * top - .1 * n.x - .06 * n.y;
        vec2 lamp = (p.xy - vec2(-88., 62.)) / vec2(420., 285.);
        vec3 timber = mix(vec3(.31,.185,.122),vec3(.535,.352,.221), .5 + .34 * stain);
        vec3 color = timber * tone * light * (.65 + .47 * exp(-dot(lamp,lamp)));
        color += .116 * top * texture2D(grain, p.xy / 221.).g;
        color += vec3(.17,.123,.075) * smoothstep(.16,.88,top) * (1. - smoothstep(.90,1.,top));
        gl_FragColor = vec4(color,1.);
      }`,
  })
}

// A single draw call for the recessed dark steel frame, no shadows or depth
// writes. Draw *behind* the slab, never in front of a model (even at Z<0).
function supportFrame() {
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(),
    new THREE.MeshLambertMaterial({ color: 0x27292b, depthWrite: false }), 10)
  mesh.name = 'Bench support (view only)'
  mesh.raycast = () => {}
  mesh.renderOrder = -11
  const m = new THREE.Matrix4()
  return {
    mesh,
    fit({ width, depth }: ReturnType<typeof benchSize>) {
      const x = width / 2 - 78, y = depth / 2 - 65
      let i = 0
      function beam(cx: number, cy: number, z: number, w: number, d: number, h: number) {
        mesh.setMatrixAt(i++, m.makeScale(w, d, h).setPosition(cx, cy, -THICKNESS / 2 - z))
      }
      for (const side of [-1, 1]) {
        for (const end of [-1, 1]) beam(side * x, end * y, 370, 48, 48, 740)
        beam(side * x, 0, 30, 42, y * 2 - 48, 60)
        beam(side * x, 0, 610, 42, y * 2 - 48, 42)
        beam(0, side * y, 30, x * 2 - 48, 42, 60)
      }
      mesh.instanceMatrix.needsUpdate = true
      mesh.computeBoundingSphere()
    },
    dispose() { mesh.dispose(); mesh.geometry.dispose(); mesh.material.dispose() },
  }
}

function backdrop() {
  // Out-of-focus strip of workshop around the bench. Only a backdrop: no
  // extra lights, shadow casters, files, moving parts, or links to the scene.
  const image = document.createElement('canvas')
  image.width = 1024
  image.height = 256
  const c = image.getContext('2d')
  if (!c) return null
  const patch = (x: number, y: number, w: number, h: number, color: string) => {
    c.fillStyle = color
    c.fillRect(x, y, w, h)
  }
  patch(0, 0, 1024, 256, '#17191a')
  const floor = c.createLinearGradient(0, 110, 0, 220)
  floor.addColorStop(0, '#121515')
  floor.addColorStop(.36, '#292828')
  floor.addColorStop(1, '#181919')
  c.fillStyle = floor
  c.fillRect(0, 110, 1024, 146)
  for (const x of [16, 176, 305, 470, 613, 805]) {
    patch(x, 33, 122, 76, '#282827')
    // Rollaway storage and warm task lighting.
    patch(x + 2, 82, 112, 26, x === 305 ? '#491d17' : '#121619')
    for (let i = 0; i < 4; i++) {
      patch(x + 5 + i * 28, 84, 24, 23, x === 305 ? '#632a1d' : '#282b2f')
      for (let j = 0; j < 4; j++) patch(x + 7 + i * 28, 85 + j * 6, 20, 1, '#77736c')
    }
    patch(x, 48, 115, 30, x === 305 ? '#57402b' : '#2c2926')
    patch(x - 3, 77, 126, 4, '#735538')
    for (let j = 0; j < 24; j++) {
      const h = 3 + (x + j * 11) % 13
      patch(x + j * 5, 77 - h, 3, h, ['#111415', '#907044', '#363739', '#151718'][j % 4])
    }
    patch(x - 2, 43, 123, 5, '#131313')
    patch(x + 21, 48, 78, 2, x === 305 ? '#ffce83' : '#857763')
  }
  for (const x of [197, 655]) {
    patch(x - 5, 14, 86, 56, '#171c21')
    for (let i = 0; i < 4; i++) {
      patch(x + i * 20, 20, 16, 23, '#8ba3ab')
      patch(x + i * 20, 46, 16, 20, '#536b73')
    }
  }
  c.filter = 'blur(1.95px)'
  c.drawImage(image, 0, 0)
  const texture = new THREE.CanvasTexture(image)
  texture.wrapS = THREE.RepeatWrapping
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

export function createWorkbench(host: HTMLElement, scene: THREE.Scene,
  grid: THREE.Mesh, shadow: THREE.Mesh, redraw: () => void) {
  const prior = scene.background
  const room = backdrop()
  const grain = grainTile()
  const wood = worktopMaterial(grain)
  let size = benchSize(new THREE.Box3())
  const slab = () => new RoundedBoxGeometry(size.width, size.depth, THICKNESS, 2, 3)
  const top = new THREE.Mesh(slab(), wood)
  top.position.z = -THICKNESS * .5 - .05
  top.renderOrder = -10
  top.raycast = () => {}
  top.name = 'Work surface (view only)'
  const frame = supportFrame()
  frame.fit(size)
  top.add(frame.mesh)
  scene.add(top)
  let mode: Surface = 'wood'
  const select = document.createElement('select')
  select.id = 'work-surface'
  select.setAttribute('aria-label', 'Work surface (view only)')
  select.style.cssText = 'width:auto;max-width:100%;font-size:12px'
  select.title = 'Display only. The workbench is never included in your STL.'
  select.append(new Option('Workbench', 'wood'), new Option('Wood + grid', 'wood-grid'), new Option('Draft grid', 'grid'))
  select.onchange = () => {
    mode = select.value === 'grid' || select.value === 'wood-grid' ? select.value : 'wood'
    redraw()
  }
  const bar = host.parentElement?.querySelector('.workbar')
  if (bar) bar.insertBefore(select, bar.lastElementChild)
  return {
    fit(box: THREE.Box3) {
      const next = benchSize(box)
      if (next.width === size.width && next.depth === size.depth) return
      size = next
      top.geometry.dispose()
      top.geometry = slab()
      frame.fit(size)
    },
    update(camera: THREE.OrthographicCamera, target: THREE.Vector3) {
      const view = surfaceLayers(mode, camera.position.z, target.z)
      top.visible = view.wood
      scene.background = view.wood && room ? room : prior
      if (view.wood && room) {
        const { x, y, z } = camera.position
        const yaw = Math.atan2(target.y - y, target.x - x) / (Math.PI * 2)
        const tilt = (z - target.z) / camera.position.distanceTo(target)
        const width = Math.min(.75, .18 * camera.right / camera.top)
        room.repeat.set(width, .52)
        room.offset.set(.68 - yaw - .5 * width, Math.max(0, .31 - tilt * .58))
      }
      grid.visible = view.grid
      shadow.visible = view.shadow
      if (view.wood) {
        // The Table sets both quads to its infinite drafting extent before
        // each update. Constrain the overlays to the physical slab instead.
        grid.scale.set(size.width - 6, size.depth - 6, 1)
        grid.position.set(0, 0, -.015)
        shadow.scale.copy(grid.scale)
        shadow.position.copy(grid.position)
      }
    },
    dispose() {
      select.onchange = null
      select.remove()
      scene.remove(top)
      scene.background = prior
      top.geometry.dispose()
      frame.dispose()
      wood.dispose()
      grain.dispose()
      room?.dispose()
    },
  }
}
