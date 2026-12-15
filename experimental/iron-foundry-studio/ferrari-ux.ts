import type { Piece } from './terrain'
import { seatingFor, sizeHint, baseHint } from './ferrari-ux-seating'
import './ferrari-ux.css'

export function mountSeating(host: HTMLElement, move: (id: string, position: Piece['position']) => void) {
  const panel = document.createElement('div')
  panel.className = 'ferrari-ux-seat'
  panel.hidden = true
  const status = document.createElement('div')
  status.setAttribute('role', 'status')
  const base = document.createElement('strong')
  const size = document.createElement('div')
  size.title = 'A1: 256 × 256 × 256 mm. Model size only. Check supports and margins in the slicer. Rotated outer boxes may overestimate width or length.'
  const caution = document.createElement('div')
  caution.textContent = 'Another piece may be in the way of a drop to the table. Leave here if supported.'
  const action = document.createElement('button')
  action.type = 'button'
  status.append(base, size, caution)
  panel.append(status, action)
  host.append(panel)

  return {
    render(piece: Piece | undefined, pieces: Piece[], assets: Parameters<typeof seatingFor>[2], locked: boolean) {
      action.onclick = null
      panel.hidden = !piece
      if (!piece) return
      const check = seatingFor(piece, pieces, assets)
      caution.hidden = check?.action !== 'obstructed'
      action.hidden = !check?.target
      action.disabled = locked || action.hidden
      base.textContent = check ? baseHint(check) : 'Source dimensions unavailable'
      size.textContent = check ? sizeHint(check) : ''
      size.classList.toggle('warn', Boolean(check?.size.some(d => d > 256 + 1e-8)))
      if (!check?.target) return
      const target = check.target
      action.textContent = (check.action === 'drop' ? 'Drop' : 'Lift') +
        (check.grouped ? ' group' : '') + ' to table'
      action.onclick = () => { if (!locked) move(piece.id, target) }
    },
  }
}
