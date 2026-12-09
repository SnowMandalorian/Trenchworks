import * as THREE from 'three'
import type { Finish, MeshData } from '../geometry/buildTile'
import type { Kind } from '../geometry/profile'
const colors: Record<Finish, string> = {
  earth: '#857452',concrete:'#92938b',
  wood: '#987b58',
  canvas: '#999462',
  crate: '#998059',
  metal: '#798078',
}
export function geometryFor(m: MeshData) {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(m.positions, 3))
  g.setIndex(new THREE.BufferAttribute(m.indices, 1))
  const flat = g.toNonIndexed()
  g.dispose()
  flat.computeVertexNormals()
  m.groups.forEach((s, i) => flat.addGroup(s.start, s.count, i))
  return flat
}
export function materialFor(f: Finish, selected = false) {
  const mat = new THREE.MeshStandardMaterial({
    color: selected ? '#c4cb79' : colors[f],
    roughness: 0.96,
    flatShading: true,
  })
  mat.onBeforeCompile = (s) => {
    s.vertexShader =
      'varying vec3 localPoint;\nvarying vec3 localNormal;\n' +
      s.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n localPoint=position;localNormal=normal;',
      )
    s.fragmentShader =
      'varying vec3 localPoint;\nvarying vec3 localNormal;\n' +
      s.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
      vec3 p=localPoint;
      float grain=fract(sin(dot(floor(p*2.2),vec3(13.1,37.7,17.3)))*4374.34);
      float broad=sin(p.x*0.31+sin(p.y*.34))*sin(p.y*.21+p.z*.2);
      diffuseColor.rgb*=.87+.18*grain+.06*broad;
      ${
        f === 'earth'
          ? `float strata=sin(p.z*1.2+.9*sin(p.x*.07+p.y*.06));
      diffuseColor.rgb*=mix(vec3(.78,.72,.66)*(.96+.05*strata),vec3(1.1,1.1,.99),max(0.,localNormal.z));
      if(p.z<3.4)diffuseColor.rgb*=vec3(.72,.71,.68);`
          : f === 'wood' || f === 'crate'
            ? `float grainLine=sin(p.x*1.3+.12*sin(p.y*.31)+p.z*.22);
      diffuseColor.rgb*=.94+.12*grainLine;`
            : ``
      }
    `,
      )
  }
  mat.customProgramCacheKey = () => f
  return mat
}
export function makeThumbnails(items: Record<Kind, MeshData>) {
  const renderer = new THREE.WebGLRenderer({
    alpha: true,
    antialias: true,
    preserveDrawingBuffer: true,
  })
  renderer.setSize(260, 160)
  renderer.setClearColor(0x000000, 0)
  const result = {} as Record<Kind, string>
  try {
    for (const kind of Object.keys(items) as Kind[]) {
      const scene = new THREE.Scene(),
        m = items[kind],
        g = geometryFor(m),
        materials = m.groups.map((s) => materialFor(s.finish))
      const obj = new THREE.Mesh(g, materials)
      obj.rotation.x = -Math.PI / 2
      scene.add(obj)
      const bounds = new THREE.Box3().setFromObject(obj),
        center = bounds.getCenter(new THREE.Vector3())
      const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 500)
      cam.position
        .copy(center)
        .add(new THREE.Vector3(45, 32, kind === 'ladder' ? -62 : 62))
      cam.lookAt(center)
      cam.updateMatrixWorld()
      const pts = g.getAttribute('position'),
        v = new THREE.Vector3(),
        extent = new THREE.Box3()
      for (let i = 0; i < pts.count; i++) {
        v.fromBufferAttribute(pts, i)
          .applyMatrix4(obj.matrixWorld)
          .applyMatrix4(cam.matrixWorldInverse)
        extent.expandByPoint(v)
      }
      const span = extent.getSize(v),
        hh = Math.max(span.y / 2, span.x / (2 * 1.625)) * 1.16
      cam.left = -hh * 1.625
      cam.right = -cam.left
      cam.top = hh
      cam.bottom = -hh
      cam.updateProjectionMatrix()
      scene.add(new THREE.HemisphereLight(0xfff5dd, 0x726c55, 2))
      const sun = new THREE.DirectionalLight(0xffefd6, 2.3)
      sun.position.set(-30, 65, 45)
      scene.add(sun)
      renderer.render(scene, cam)
      result[kind] = renderer.domElement.toDataURL()
      g.dispose()
      materials.forEach((x) => x.dispose())
    }
    return result
  } finally {
    renderer.dispose()
    renderer.forceContextLoss()
  }
}
