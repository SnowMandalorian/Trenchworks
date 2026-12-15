import type { AssetData } from './assets'
import type { SavedScene } from './storage'
import { dimensions, hasResizedSource, resizeAtBase } from './precision'
import './precision.css'

type Piece = SavedScene['pieces'][number]
const asMM = (mm: number) => String(Number(mm.toPrecision(6)))
const sizeLabel = (numbers: number[]) => numbers.map(asMM).join(' × ') + ' mm'

export function bindResize(
  change: (id: string, update: Pick<Piece, 'scale' | 'position'>) => void,
  canChange: () => boolean,
  clearPreview: () => void,
) {
  const el = (id: string) => document.getElementById(id)!
  const axis = el('resize-axis') as HTMLSelectElement
  const mm = el('resize-mm') as HTMLInputElement
  const reset = el('resize-reset') as HTMLButtonElement
  const apply = el('resize-apply') as HTMLButtonElement
  const preview = el('preview') as HTMLButtonElement
  const message = el('resize-message')
  let selected: Piece | undefined
  let original: AssetData['bounds'] | undefined
  let dirty = false

  function display() {
    dirty = false
    apply.disabled = true
    message.textContent = ''
    mm.value = selected && original ? asMM(dimensions(original, selected.scale)[axis.selectedIndex]) : ''
  }
  function commit(scale: number) {
    if (!selected || selected.group || !original || !canChange()) return
    try {
      const next = resizeAtBase(selected, original, scale)
      if (selected.scale !== next.scale) { dirty = false; change(selected.id, next) }
      else { display(); preview.disabled = false }
    } catch (error) {
      message.textContent = error instanceof Error ? error.message : 'Check the size in mm.'
    }
  }
  axis.onchange = () => {
    if (dirty) preview.disabled = false
    display()
  }
  mm.oninput = () => {
    if (!canChange()) return
    if (!dirty) clearPreview()
    dirty = true
    apply.disabled = false
    preview.disabled = true
    message.textContent = 'Resize to apply, or Escape to cancel.'
  }
  apply.onclick = () => {
    if (!dirty || !original) return
    const size = dimensions(original)[axis.selectedIndex]
    if (!(size > 0)) { message.textContent = 'That side is flat. Choose another measurement.'; return }
    if (!(mm.valueAsNumber > 0)) { message.textContent = 'Enter a positive size in mm.'; return }
    commit(mm.valueAsNumber / size)
  }
  mm.onkeydown = e => {
    if (e.key === 'Enter') { e.preventDefault(); apply.click() }
    if (e.key === 'Escape' && dirty) { display(); preview.disabled = false }
  }
  reset.onclick = () => commit(1)
  return {
    pending: () => dirty,
    render(piece: Piece | undefined, asset: Pick<AssetData,'bounds'|'edit'> | undefined, dense: boolean) {
      // A nudge, a move or a background save must not silently discard an uncommitted dimension.
      const retain = dirty && piece && !piece.group && piece.id === selected?.id &&
        piece.hash === selected.hash && piece.scale === selected.scale
      selected = piece
      original = asset?.bounds
      el('resize-panel').hidden = !piece || !asset
      if (retain) preview.disabled = true
      else display()
      if (!piece || !asset) return
      axis.disabled = mm.disabled = !!piece.group
      reset.disabled = !!piece.group || piece.scale === 1
      el('resize-source').textContent = sizeLabel(dimensions(asset.bounds))
      el('resize-current').textContent = sizeLabel(dimensions(asset.bounds, piece.scale))
      el('resize-note').textContent = [
        piece.group ? 'Ungroup to resize a piece.' : '',
        piece.scale !== 1 ? 'Resized from original · ' + asMM(piece.scale * 100) + '%' : '',
        hasResizedSource(asset.edit) ? 'Made from a resized original.' : '',
        dense ? 'Dense working copies use source size, not Table size.' : '',
      ].filter(Boolean).join(' ')
    },
  }
}
