import './scene-list.css'
import {referenceAsset} from './references'

type Piece = {
  id: string
  hash: string
  label?: string
  position: [number, number, number]
  rotation: number
  scale: number
  mirror: boolean
}

type Shelf = ReadonlyMap<string, { name: string; preview?: Float32Array }>

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = '') {
  const el = document.createElement(tag)
  if (className) el.className = className
  el.textContent = text
  return el
}

function action(text: string) {
  const button = element('button', '', text)
  button.type = 'button'
  return button
}

const cleanName = (s: string) => s.replace(/[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim()
const round = (n: number) => String(Number(n.toFixed(2)))

/** Only UI metadata. No Shelf writes, STL buffers or global keyboard listeners. */
export function mountSceneList(root: HTMLElement, pick: (id: string) => void,
  rename: (id: string, label: string | undefined) => void) {
  const bar = element('div', 'scene-bar')
  const toolbar = element('div', 'scene-controls')
  const caption = element('strong', 'scene-caption', 'On the Table')
  const filter = element('input', 'scene-filter')
  filter.type = 'search'
  filter.maxLength = 128
  filter.placeholder = 'Find placed pieces'
  filter.setAttribute('aria-label', 'Find placed pieces by name or STL')
  filter.setAttribute('aria-controls', root.id)
  const renameButton = action('Rename')
  renameButton.title = 'Rename selected piece (F2 on a piece)'
  const editor = element('div', 'scene-editor')
  const name = element('input')
  name.type = 'text'
  name.maxLength = 64
  name.autocomplete = 'off'
  name.setAttribute('aria-label', 'Piece name')
  const save = action('Save name')
  save.className = 'gold'
  const cancel = action('Cancel')
  cancel.setAttribute('aria-label', 'Cancel rename')
  const hint = element('span', 'scene-hint', 'Clear to restore filename. Shelf files stay unchanged.')
  hint.id = 'scene-name-hint'
  name.setAttribute('aria-describedby', hint.id)
  const feedback = element('span', 'scene-feedback')
  feedback.setAttribute('role', 'status')
  feedback.setAttribute('aria-live', 'polite')
  toolbar.append(caption, filter, renameButton)
  editor.append(name, save, cancel, hint)
  editor.hidden = true
  bar.append(toolbar, editor, feedback)
  root.before(bar)
  root.setAttribute('role', 'group')
  if (!root.hasAttribute('aria-label')) root.setAttribute('aria-label', 'Placed pieces')

  function card(id: string) {
    const button = action('')
    const title = element('span', 'scene-title')
    const meta = element('small', 'scene-meta')
    button.append(title, meta)
    button.dataset.pieceId = id
    button.setAttribute('aria-keyshortcuts', 'F2')
    button.onclick = () => pick(id)
    button.ondblclick = () => startEdit(id)
    return {button, title, meta}
  }
  type Row = ReturnType<typeof card> & { piece: Piece; source: string; match: string }
  let rows: Row[] = []
  let selected: string | null = null
  let editing: string | null = null
  let locked = true
  const rowFor = (id: string | null) => rows.find(row => row.piece.id === id)
  const visible = () => rows.filter(row => !row.button.hidden)
  function filterRows() {
    const words = filter.value.toLowerCase().trim().split(/\s+/)
    for (const row of rows) row.button.hidden = !words.every(word => row.match.includes(word))
    const count = visible().length
    feedback.textContent = !count && rows.length ? 'No matches. Clear the search to show all pieces.'
      : count < rows.length ? count + ' of ' + rows.length + ' shown' : ''
    renameButton.disabled = locked || !selected || !!rowFor(selected)?.button.hidden
  }

  function reveal(button: HTMLButtonElement) {
    // Scroll only the object list. A selection in the 3D view must not pull
    // focus from the canvas or scroll the entire application.
    const card = button.getBoundingClientRect(), list = root.getBoundingClientRect()
    if (card.top < list.top) root.scrollTop += card.top - list.top - 4
    else if (card.bottom > list.bottom) root.scrollTop += card.bottom - list.bottom + 4
  }

  function endEdit(restoreFocus = false) {
    const target = rowFor(editing)?.button
    editing = null
    toolbar.hidden = false
    editor.hidden = true
    if (restoreFocus && target && !target.hidden) target.focus()
  }
  function startEdit(id: string | null) {
    if (!id || locked) return
    const row = rowFor(id)
    if (!row || row.button.hidden) return
    if (selected !== id) pick(id)
    if (selected !== id || locked) return
    editing = id
    toolbar.hidden = true
    editor.hidden = false
    name.placeholder = row.source
    name.value = row.piece.label ?? ''
    name.focus()
    name.select()
  }
  function apply() {
    if (!editing || editing !== selected || locked) return
    const id = editing, row = rowFor(id)
    if (!row) return
    const next = cleanName(name.value) || undefined
    endEdit(true)
    if (row.piece.label === next) return
    filter.value = ''
    rename(id, next)
  }
  renameButton.onclick = () => startEdit(selected)
  cancel.onclick = () => endEdit(true)
  save.onclick = apply
  name.onkeydown = event => {
    if (event.isComposing) return
    if (event.key === 'Enter' || event.key === 'Escape') {
      event.preventDefault()
      event.key === 'Enter' ? apply() : endEdit(true)
    }
  }
  filter.oninput = filterRows
  filter.onkeydown = event => {
    if (event.isComposing || locked) return
    if (event.key === 'Escape') {
      event.preventDefault()
      filter.value = ''
      filterRows()
      const current = rowFor(selected)
      if (current) reveal(current.button)
    }
    if (event.key === 'Enter' || event.key === 'ArrowDown') {
      event.preventDefault()
      const first = visible()[0]
      if (first) {
        first.button.focus()
        if (event.key === 'Enter') pick(first.piece.id)
      }
    }
  }
  root.onkeydown = event => {
    if (locked || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const shown = visible()
    const index = shown.findIndex(row => row.button === event.target)
    if (index < 0) return
    if (event.key === 'F2') {
      event.preventDefault()
      startEdit(shown[index].piece.id)
      return
    }
    if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const width = shown.findIndex(row => row.button.offsetTop !== shown[0].button.offsetTop)
    const step = width === -1 ? shown.length : width
    const to = event.key === 'Home' ? 0 : event.key === 'End' ? shown.length - 1 :
      index + (event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowDown' ? step : -step)
    shown[Math.max(0, Math.min(to, shown.length - 1))].button.focus()
  }

  return {
    render(pieces: readonly Piece[], assets: Shelf, nextSelected: string | null, blocked: boolean) {
      const changed = nextSelected !== selected
      const focused = rows.find(row => row.button === document.activeElement)?.piece.id
      if (editing && (changed || blocked || !pieces.some(p => p.id === editing))) endEdit()
      selected = nextSelected
      locked = blocked
      bar.hidden = !pieces.length
      if (!pieces.length) filter.value = ''
      // Keep existing controls mounted while selecting and editing. Replacing a
      // focused button on the first click also drops the second half of a double-click.
      const rebuild = rows.length !== pieces.length || rows.some((row, i) => row.piece.id !== pieces[i].id)
      rows = pieces.map((piece, index) => {
        const asset = referenceAsset(piece.hash) ?? assets.get(piece.hash)
        const source = asset?.name ?? 'Missing original'
        const title = (index + 1) + '. ' + (piece.label ?? source)
        const controls = rebuild ? card(piece.id) : rows[index]
        const { button } = controls
        const [x, y, z] = piece.position.map(round)
        const pose = 'X ' + x + '   Y ' + y + '   Z ' + z + ' mm'
        const details = [pose, round(piece.rotation) + '°', round(piece.scale) + '×', piece.mirror && 'Mirrored'].filter(Boolean).join(' · ')
        button.title = [title, piece.label && source, details, 'F2 to rename'].filter(Boolean).join('\n')
        button.setAttribute('aria-pressed', String(piece.id === selected))
        button.disabled = locked
        const meta = (piece.label ? source : pose) +
          (asset?.preview?.length === 0 ? ' · Preview unavailable' : '')
        if (controls.title.textContent !== title) controls.title.textContent = title
        if (controls.meta.textContent !== meta) controls.meta.textContent = meta
        return { ...controls, piece, source, match: (title + ' ' + source).toLowerCase() }
      })
      if (rebuild) root.replaceChildren(...rows.map(row => row.button))
      const selectedRow = rowFor(selected)
      if (changed && selectedRow && filter.value && !filter.value.toLowerCase().trim().split(/\s+/).every(w => selectedRow.match.includes(w))) filter.value = ''
      filterRows()
      const restore = rebuild && focused && rowFor(focused)
      if (restore && !restore.button.hidden && !locked) restore.button.focus({ preventScroll: true })
      if (changed && selectedRow && !selectedRow.button.hidden) reveal(selectedRow.button)
    },
  }
}
