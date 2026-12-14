import * as THREE from 'three'

export type Finish = 'clay' | 'stone' | 'iron'

// One shared, deterministic 256 KiB volume, not a texture per piece. Object-local
// sampling keeps each wash fixed to the sculpt during drags, mirrors and orbits.
// Mipmap filtering fades fine stippling at distance rather than sparkling.
function stippleVolume() {
  const n = 64
  const pixels = new Uint8Array(n ** 3)
  let seed = 0x195a3f19
  for (let i = 0; i < pixels.length; i++) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    pixels[i] = seed >>> 24
  }
  const volume = new THREE.Data3DTexture(pixels, n, n, n)
  volume.format = THREE.RedFormat
  volume.wrapS = volume.wrapT = volume.wrapR = THREE.RepeatWrapping
  volume.magFilter = THREE.LinearFilter
  volume.minFilter = THREE.LinearMipmapLinearFilter
  volume.generateMipmaps = true
  volume.needsUpdate = true
  return volume
}

export function makeFinishPalette() {
  const grain = stippleVolume()
  function material(base: number, stain: number, highlight: number, iron: boolean) {
    const mat = new THREE.MeshStandardMaterial({
      color: base, roughness: iron ? .64 : .91, metalness: iron ? .19 : 0,
      flatShading: true, side: THREE.DoubleSide,
    })
    mat.onBeforeCompile = shader => {
      shader.uniforms.ifsGrain = { value: grain }
      shader.uniforms.ifsStain = { value: new THREE.Color(stain) }
      shader.uniforms.ifsHighlight = { value: new THREE.Color(highlight) }
      shader.uniforms.ifsIron = { value: iron ? 1 : 0 }
      shader.vertexShader = 'varying vec3 ifsLocal;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>', '#include <begin_vertex>\nifsLocal = position;')
      shader.fragmentShader = `
        varying vec3 ifsLocal;
        uniform highp sampler3D ifsGrain;
        uniform vec3 ifsStain;
        uniform vec3 ifsHighlight;
        uniform float ifsIron;
      ` + shader.fragmentShader.replace('#include <normal_fragment_begin>', `
        #include <normal_fragment_begin>
        // The Table is Z-up. Only the pigment changes, never model positions or normals.
        float up = clamp(dot(normal, viewMatrix[2].xyz), 0., 1.);
        vec3 p = ifsLocal / 64.;
        float wash = texture(ifsGrain, p * .135).r;
        float bloom = texture(ifsGrain, p * .57).r;
        float speck = texture(ifsGrain, p * 2.38).r;
        float tooth = texture(ifsGrain, p * 7.17).r;
        float stainField = .48 * wash + .28 * bloom + .16 * speck + .08 * tooth;
        float weather = smoothstep(.53, .68, stainField + mix(.055, -.055, ifsIron) * up);
        vec3 pigment = mix(diffuseColor.rgb, ifsStain, weather * .95);
        float dry = (.08 + .3 * up) * smoothstep(.19, .79, .56 * tooth + .44 * speck);
        diffuseColor.rgb = mix(pigment, ifsHighlight, dry) * (.67 + .30 * bloom + .22 * speck + .14 * tooth);
        roughnessFactor = min(1., roughnessFactor + weather * .23);
      `)
    }
    mat.customProgramCacheKey = () => 'ifs-terrain-wash-v1'
    return mat
  }
  const stone = material(0x9b9284, 0x505c38, 0xeee5cf, false)
  const iron = material(0x495866, 0xb3582c, 0xadb8bd, true)
  return { stone, iron, dispose() { stone.dispose(); iron.dispose(); grain.dispose() } }
}

// The control belongs to the viewport, not a geometry form or project history.
export function addFinishControl(host: HTMLElement, change: (mode: Finish) => void) {
  const label = document.createElement('label')
  label.style.cssText = 'display:flex;align-items:center;gap:7px;white-space:nowrap;max-width:100%'
  label.append('View only')
  const select = document.createElement('select')
  select.style.width = 'auto'
  select.setAttribute('aria-label', 'Table finish (view only)')
  select.title = 'Changes the Table finish only. STL files stay unpainted.'
  select.append(new Option('Clay', 'clay'), new Option('Mossy stone', 'stone'), new Option('Oxidized iron', 'iron'))
  select.onchange = () => change(select.value === 'stone' || select.value === 'iron' ? select.value : 'clay')
  label.append(select)
  const bar = host.parentElement?.querySelector('.workbar')
  if (bar) bar.insertBefore(label, bar.lastElementChild)
  else {
    label.style.cssText += ';position:absolute;top:8px;right:8px'
    host.append(label)
  }
  return label
}
