import type { Mesh, OrthographicCamera } from 'three'
import { Vector3 } from 'three'
import { nudgePosition } from './precision'

/** The controls aren't part of the mesh, pick list, fit bounds, history or export. */
export function createNudges(host: HTMLElement,
  move: (id: string, position: [number,number,number]) => void, canMove: () => boolean) {
  const root = document.createElement('div')
  root.className = 'axis-nudges'
  root.setAttribute('role', 'group')
  root.setAttribute('aria-label', 'Move selected piece along table axes')
  root.hidden = true
  host.append(root)
  const resize = document.createElement('button')
  resize.type = 'button'
  resize.className = 'piece-scale-handle'
  resize.hidden = true
  resize.textContent = '↗'
  resize.setAttribute('aria-label', 'Resize selected piece')
  resize.title = 'Resize: drag up-right to enlarge, down-left to shrink. Arrow keys also work.'
  host.append(resize)
  let target: Mesh | null = null
  const step = document.createElement('select')
  step.setAttribute('aria-label', 'Distance per arrow click')
  for (const d of [.1, 1, 5]) step.append(new Option(d + ' mm', String(d), false, d === 1))
  const controls = ([0, 1, 2] as const).map(axis => {
    const label = 'XYZ'[axis]
    const group = document.createElement('span')
    group.className = 'axis-' + label
    root.append(group)
    const buttons = [-1,1].map(sign => {
      const button = document.createElement('button')
      button.type = 'button'
      button.dataset.nudge = (sign === 1 ? '+' : '-') + label
      const name = 'Move ' + (sign === 1 ? 'positive ' : 'negative ') + label
      button.setAttribute('aria-label', name)
      button.title = name + ' (world axis)'
      const arrow = document.createElement('span')
      arrow.setAttribute('aria-hidden','true')
      button.append(arrow)
      button.onclick = () => {
        if (!target || !canMove()) return
        move(target.name, nudgePosition(target.position.toArray(), axis, sign * Number(step.value)))
      }
      group.append(button)
      if (sign === -1) group.append(label)
      return arrow
    })
    return buttons
  })
  root.append(step)
  const screen = new Vector3()
  function draw(mesh: Mesh | null, camera: OrthographicCamera, width: number, height: number, resizing = false, resizeAllowed = true) {
    target = mesh
    resize.hidden = true
    root.hidden = !mesh
    if (!mesh) { resize.hidden = true; return }
    // Project the local bounding box, not the display triangles. No per-vertex work.
    const { min, max } = mesh.geometry.boundingBox!
    let top = Infinity, bottom = -Infinity, left = Infinity, right = -Infinity
    for (const x of [min.x,max.x]) for (const y of [min.y,max.y]) for (const z of [min.z,max.z]) {
      screen.set(x,y,z).applyMatrix4(mesh.matrixWorld).project(camera)
      top = Math.min(top, (1 - screen.y) * height / 2)
      bottom = Math.max(bottom, (1 - screen.y) * height / 2)
      left = Math.min(left, (screen.x + 1) * width / 2)
      right = Math.max(right, (screen.x + 1) * width / 2)
    }
    if (bottom < 0 || top > height || right < 0 || left > width) { root.hidden = true; resize.hidden = !resizing; return }
    resize.hidden = !resizeAllowed
    if (!resizing) resize.style.left = Math.max(19, Math.min(right + 17, width - 19)) + 'px'
    if (!resizing) resize.style.top = Math.max(19, Math.min((top + bottom) / 2, height - 19)) + 'px'
    root.style.setProperty('--center', (left + right) / 2 + 'px')
    root.style.top = Math.max(6, Math.min(top - 48, height - 46)) + 'px'
    // In an orthographic view the two screen basis rows give world-axis directions.
    const view = camera.matrixWorldInverse.elements
    controls.forEach(([minus,plus], axis) => {
      const x = view[axis*4], y = -view[axis*4 + 1]
      const visible = Math.hypot(x,y) > .04
      const angle = Math.atan2(y,x)
      for (const arrow of [minus,plus]) {
        const positive = arrow === plus
        const text = visible ? '' : positive ? '+' : '−'
        if (arrow.textContent !== text) arrow.textContent = text
        arrow.style.transform = visible ? 'rotate(' + (angle + (positive ? 0 : Math.PI)) + 'rad)' : ''
      }
    })
  }
  return { draw, resize, dispose: () => { root.remove(); resize.remove() } }
}
