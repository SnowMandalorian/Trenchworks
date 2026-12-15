import { clearance, matches, type Fit, type Piece, type Terrain } from './terrain'
import { supportingContact } from './straightFace'
import { placementContact, type Contact } from './placementContact'
import { members } from './assembly'

export function fitPanel(host: {
  pieces: () => Piece[]
  selected: () => Piece | undefined
  name: (p: Piece) => string
  read: (hash: string) => Promise<Blob | undefined>
  apply: (fit: Fit) => void
  preview: (fit?: Fit) => void
  group: (other?: Piece) => void
  slide: (id: string, position: Piece['position']) => void
  available: () => boolean
}) {
  const el = (id: string) => document.getElementById(id)!
  const touch = el('snap-to-touch') as HTMLButtonElement
  const mate = el('mate') as HTMLSelectElement
  const banner = el('fit-banner'),
    info = el('fit-info')
  const data = new Map<string, Terrain>(),
    failed = new Set<string>()
  let candidates: Fit[] = [],
    index = 0,
    locked = true
  let job: { hash: string; stop: () => void } | undefined
  const other = () => host.pieces().find((q) => q.id === mate.value)
  const current = () => candidates[index]
  function message(text = '', warn = false) {
    banner.textContent = text
    banner.hidden = !text
    banner.dataset.alert = String(warn)
  }
  let stopCheck: (() => void) | undefined
  const check = el('check-fit') as HTMLButtonElement
  function reset() {
    stopCheck?.()
    candidates = []
    index = 0
    for (const id of ['cycle', 'accept', 'hide-fit']) el(id).hidden = true
    message()
  }
  function show() {
    const f = current()
    host.preview(f)
    if (!f) return
    el('cycle').hidden = candidates.length < 2
    el('accept').hidden = el('hide-fit').hidden = false
    const lift = Math.abs(f.step) > 0.001 ? ' � bases differ by ' + Math.abs(f.step).toFixed(2) + ' mm' : ''
    const gap = f.gap > 0.001 ? ' � gap ' + f.gap.toFixed(3) + ' mm' : ''
    const mismatch = f.widthDelta > 0.05 ? ' � widths differ by ' + f.widthDelta.toFixed(2) + ' mm' : ''
    const label =
      'Fit ' + (index + 1) + ' of ' + candidates.length + ' � floors at ' + f.center[2].toFixed(2) + ' mm'
    message(label + gap + lift + mismatch, !!gap || !!lift || !!mismatch)
    info.textContent = label + ' � turn ' + f.turn.toFixed(1) + '�' + gap + lift + mismatch + '. Preview only.'
  }
  function fits(p: Piece, targets: Piece[]) {
    const a = data.get(p.hash)
    if (!a || p.group) return []
    const result: Fit[] = []
    for (const q of targets) {
      const b = data.get(q.hash)
      if (!b || p.id === q.id) continue
      for (const f of matches(p, q, a, b)) {
        // Never approve a snap against one tile at the expense of a third.
        const blocked = host.pieces().some((r) => {
          if (r.id === p.id || r.id === q.id) return false
          const t = data.get(r.hash)
          return !t || clearance(f.pose, r, a, t).kind === 'uncertain'
        })
        if (!blocked) result.push(f)
      }
    }
    return result.sort((a, b) => a.score - b.score)
  }
  // Explicit placement only. A wall contact cannot authorize trench overlap
  // or Join. Re-evaluate on click and refuse any uncertain third-piece fit.
  function walls(p: Piece, q: Piece, propose = false): Contact | undefined {
    const a = data.get(p.hash), b = data.get(q.hash)
    if (p.group || !a || !b || a.ports.length || b.ports.length) return
    let budget = 8192 - (a.wall?.triangles ?? 0) * (b.wall?.triangles ?? 0)
    if (budget < 0) return
    const pair: Contact | undefined = a.wall && b.wall ? placementContact(p, a.wall, q, b.wall, propose) :
      supportingContact(p, a.straight ?? [], q, b.straight ?? [], propose)
    if (!pair || pair.state === 'unknown') return
    if (pair.snap) {
      const moved = { ...p, position: pair.snap }
      for (const r of host.pieces()) {
        if (r.id === p.id || r.id === q.id) continue
        const t = data.get(r.hash)
        if (t && clearance(moved, r, a, t).kind !== 'uncertain') continue
        if (t?.wall && a.wall && (budget -= a.wall.triangles * t.wall.triangles) >= 0 &&
            ['near','apart','touching'].includes(placementContact(moved, a.wall, r, t.wall, false).state)) continue
        pair.snap = undefined
        break
      }
    }
    return pair
  }
  function wallLabel(pair: Contact) {
    const distance = pair.gap && pair.gap < 0.01 ? '<0.01' : pair.gap?.toFixed(2)
    if (pair.state === 'touching') return 'Touching � separate pieces. Join needs overlap.'
    if (pair.state === 'overlapping') return 'Overlapping � these pieces pass into each other.'
    if (pair.state === 'near') return 'Near � ' + distance + ' mm apart.'
    return 'Apart � move within 3 mm to snap.'
  }
  touch.onclick = () => {
    const p = host.selected(), q = other()
    if (locked || !host.available() || !p || !q || current() || stopCheck) return
    const pair = walls(p, q, true)
    if (pair?.snap) host.slide(p.id, pair.snap)
    else refresh()
  }
  function refresh() {
    const p = host.selected(),
      q = other()
    const group = p?.group
    ;(el('group') as HTMLButtonElement).disabled = !q || !!(p && members(p, q))
    ;(el('ungroup') as HTMLButtonElement).disabled = !group
    ;(el('match') as HTMLButtonElement).disabled = !q || !!group
    check.disabled = !q
    if (current() || stopCheck) return
    delete info.dataset.contact
    touch.hidden = touch.disabled = true
    el('match').hidden = false
    if (!p || !q) {
      info.textContent = 'Place two pieces to match their openings.'
      return
    }
    if (group) {
      info.textContent = 'Grouped � drag, turn or duplicate together. Ungroup for individual edits.'
      return
    }
    const a = data.get(p.hash),
      b = data.get(q.hash)
    if (!a || !b) {
      info.textContent =
        failed.has(p.hash) || failed.has(q.hash)
          ? 'Could not check the full source. Place by hand.'
          : 'Reading the original edges.'
      return
    }
    const wall = walls(p, q, true)
    if (wall) {
      info.dataset.contact = wall.state
      info.textContent = wallLabel(wall) + (wall.snap ? ' Snap moves only this piece.' :
        wall.state === 'near' || wall.state === 'overlapping' ? ' No clear slide. Move by hand.' : '')
      el('match').hidden = true
      touch.hidden = false
      touch.disabled = !wall.snap
      return
    }
    const { kind, gap } = clearance(p, q, a, b)
    info.textContent =
      kind === 'contact'
        ? 'Touching � trench floors aligned. Still two pieces.'
        : kind === 'gap'
          ? 'Gap of at least ' + gap.toFixed(3) + ' mm. Try Find a fit.'
          : kind === 'separated'
            ? 'Apart � drag closer or find a fit.'
            : 'Possible overlap. Move apart or find a fit.'
  }
  function schedule() {
    const hashes = new Set(host.pieces().length > 1 && host.selected() ? host.pieces().map((p) => p.hash) : [])
    if (job && !hashes.has(job.hash)) job.stop()
    if (job) return
    const hash = [...hashes].find((h) => !data.has(h) && !failed.has(h))
    if (!hash) return
    let worker: Worker | undefined
    const ticket = {
      hash,
      stop: () => {
        worker?.terminate()
        clearTimeout(timer)
        job = undefined
      },
    }
    const finish = (terrain?: Terrain) => {
      if (ticket !== job) return
      ticket.stop()
      if (terrain) data.set(hash, terrain)
      else failed.add(hash)
      refresh()
      schedule()
    }
    job = ticket
    const timer = setTimeout(() => finish(), 60000)
    host
      .read(hash)
      .then((blob) => {
        if (ticket !== job) return
        if (!blob) return finish()
        worker = new Worker(new URL('./terrain.worker.ts', import.meta.url), { type: 'module' })
        worker.onmessage = (e) => finish(e.data.terrain)
        worker.onerror = () => finish()
        worker.postMessage({ hash, blob })
      })
      .catch(() => finish())
  }
  function render(disabled: boolean) {
    locked = disabled
    const p = host.selected(),
      old = mate.value
    const choices = host.pieces().filter((q) => q.id !== p?.id)
    mate.replaceChildren(...choices.map((q) => new Option(host.name(q), q.id)))
    if (choices.some((q) => q.id === old)) mate.value = old
    ;(el('align') as HTMLFieldSetElement).disabled = disabled || !p
    for (const hash of data.keys()) if (!host.pieces().some((q) => q.hash === hash)) data.delete(hash)
    schedule()
    refresh()
  }
  function cancel() {
    reset()
    host.preview()
    refresh()
  }
  mate.onchange = cancel
  el('hide-fit').onclick = cancel
  el('match').onclick = () => {
    const p = host.selected(),
      q = other()
    if (locked || !p || !q) return
    reset()
    candidates = fits(p, [q])
    show()
    if (!current())
      info.textContent = 'No clear route. Check the widths, move nearby pieces away or place by hand.'
  }
  check.onclick = () => {
    if (stopCheck) {
      stopCheck()
      refresh()
      return
    }
    if (locked) return
    const p = host.selected(),
      q = other()
    if (!p || !q) return
    cancel()
    const worker = new Worker(new URL('./geometry.worker.ts', import.meta.url), { type: 'module' })
    const timeout = setTimeout(() => done('Check timed out. Try smaller pieces.'), 60000)
    function stop() {
      clearTimeout(timeout)
      worker.terminate()
      check.textContent = 'Check contact'
      stopCheck = undefined
    }
    function done(text: string) {
      if (stopCheck !== stop) return
      stop()
      refresh()
      info.textContent = text
    }
    stopCheck = stop
    delete info.dataset.contact
    touch.disabled = true
    check.textContent = 'Cancel check'
    info.textContent = 'Checking both originals at this placement.'
    const unknown = 'Could not rule out overlap. Check the openings or repair each copy.'
    worker.onerror = () => done(unknown)
    worker.onmessage = ({ data: r }) => {
      done(
        r.kind === 'crossing'
          ? 'Surfaces cross. Move apart or use Find a fit.'
          : r.kind === 'penetration'
            ? 'Overlap � ' + r.volume.toPrecision(4) + ' mm3. Move apart to keep pieces separate.'
            : r.kind === 'contact'
              ? 'Touching � separate pieces.'
              : r.kind === 'gap' || r.kind === 'separated'
                ? 'Apart.' + (r.gap ? ' Gap at least ' + r.gap.toPrecision(3) + ' mm.' : '')
                : unknown,
      )
    }
    Promise.all([p, q].map(async (piece) => ({ piece, blob: await host.read(piece.hash) })))
      .then((parts) => {
        if (stopCheck === stop) worker.postMessage({ kind: 'contact', parts })
      })
      .catch(() => done(unknown))
  }
  el('cycle').onclick = () => {
    if (current()) {
      index = (index + 1) % candidates.length
      show()
    }
  }
  el('accept').onclick = () => {
    if (current() && host.available()) host.apply(current())
  }
  el('group').onclick = () => {
    if (host.available() && other()) host.group(other())
  }
  el('ungroup').onclick = () => {
    if (host.available()) host.group()
  }
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && current()) cancel()
  })
  return {
    render,
    reset,
    current,
    cancel,
    contact(p: Piece, q: Piece) {
      const a = data.get(p.hash),
        b = data.get(q.hash)
      return a && b
        ? matches(p, q, a, b).find((f) => f.distance < 0.00001 && Math.abs(f.turn) < 1e-7 && f.gap < 0.00001)
        : undefined
    },
    drag(id: string, pos?: Piece['position']) {
      message()
      stopCheck?.()
      const p = host.selected()
      if (!pos) {
        refresh()
        return
      }
      if (!p || p.id !== id || locked || p.group) return
      const moved = { ...p, position: pos }
      const a = data.get(p.hash)
      if (!a?.ports.length) {
        const q = other()
        const pair = q && walls(moved, q)
        if (pair) {
          info.dataset.contact = pair.state
          info.textContent = wallLabel(pair)
          if (pair.state !== 'apart') message(info.textContent, pair.state === 'overlapping')
        }
        return
      }
      if (!(el('assist') as HTMLInputElement).checked) return
      const near = host
        .pieces()
        .filter((q) => q.id !== id && data.has(q.hash) && clearance(moved, q, a, data.get(q.hash)!).gap <= 10)
      if (near.length > 16) {
        message('Several pieces nearby � choose one in Match with', true)
        return
      }
      const best = fits(moved, near).find(
        (f) =>
          f.distance <= 9 &&
          Math.abs(f.turn) < 18 &&
          Math.abs(f.step) < 0.001 &&
          f.gap < 0.001 &&
          f.widthDelta < 0.05,
      )
      info.textContent = best
        ? 'Preview � the openings meet at ' + best.center[2].toFixed(2) + ' mm.'
        : near.length
          ? 'Check contact after placing.'
          : 'Move closer to an opening.'
      if (best) message('Floors aligned � release to snap � Alt to move freely')
      else if (near.length) message('Near an edge � check for overlap � try Find a fit', true)
      return best
    },
  }
}
