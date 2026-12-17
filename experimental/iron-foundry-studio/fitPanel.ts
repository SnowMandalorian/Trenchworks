import {
  envelope,
  clearance,
  matches,
  type Fit,
  type PlacementPreview,
  type Piece,
  type Terrain,
} from './terrain'
import { approach, inPath, type SlideJob } from './slideJob'
import type { Direction } from './slide'
import { supportingContact } from './straightFace'
import { placementContact, type Contact } from './placementContact'
import { members } from './assembly'

export function fitPanel(host: {
  pieces: () => Piece[]
  selected: () => Piece | undefined
  name: (p: Piece) => string
  read: (hash: string) => Promise<Blob | undefined>
  apply: (fit: PlacementPreview) => void
  preview: (fit?: PlacementPreview) => void
  group: (other?: Piece) => void
  available: () => boolean
}) {
  const el = (id: string) => document.getElementById(id)!
  const touch = el('snap-to-touch') as HTMLButtonElement
  const match = el('match') as HTMLButtonElement
  const mate = el('mate') as HTMLSelectElement
  const banner = el('fit-banner'),
    info = el('fit-info')
  const data = new Map<string, Terrain>(),
    failed = new Map<string, string>()
  let candidates: PlacementPreview[] = [],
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
  // Scene arrays are replaced on every edit. Never carry a contact claim
  // into another pose, mate selection, Undo or restored project.
  let lastReport: { scene: Piece[]; moving: string; target: string; note: string } | undefined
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
    touch.hidden = true
    el('match').hidden = true
    slide.disabled = true
    check.disabled = true
    el('accept').hidden = el('hide-fit').hidden = false
    const move = displacement(host.selected()!, f.pose)
    if (f.slide) {
      message('Preview · ' + move + ' · ' + f.slide.note, !f.slide.face)
      info.textContent = 'Preview only. ' + move + '. ' + f.slide.note + '. No turn or floor alignment.'
      return
    }
    const lift = Math.abs(f.step) > 0.001 ? ' · bases differ by ' + Math.abs(f.step).toFixed(2) + ' mm' : ''
    const gap = f.gap > 0.001 ? ' · gap ' + f.gap.toFixed(3) + ' mm' : ''
    const mismatch = f.widthDelta > 0.05 ? ' · widths differ by ' + f.widthDelta.toFixed(2) + ' mm' : ''
    const label =
      'Edge alignment preview ' + (index + 1) + ' of ' + candidates.length + ' · floors at ' + f.center[2].toFixed(2) + ' mm'
    message(label + gap + lift + mismatch, !!gap || !!lift || !!mismatch)
    info.textContent =
      label + ' · ' + move + ' · turn ' + f.turn.toFixed(1) + '°' + gap + lift + mismatch + '. Use Check contact to verify this placement.'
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
    const a = data.get(p.hash),
      b = data.get(q.hash)
    if (p.group || !a || !b || a.ports.length || b.ports.length) return
    let budget = 8192 - (a.wall?.triangles ?? 0) * (b.wall?.triangles ?? 0)
    if (budget < 0) return
    const pair: Contact | undefined =
      a.wall && b.wall
        ? placementContact(p, a.wall, q, b.wall, propose)
        : supportingContact(p, a.straight ?? [], q, b.straight ?? [], propose)
    if (!pair || pair.state === 'unknown') return
    if (pair.snap) {
      const moved = { ...p, position: pair.snap }
      for (const r of host.pieces()) {
        if (r.id === p.id || r.id === q.id) continue
        const t = data.get(r.hash)
        if (t && clearance(moved, r, a, t).kind !== 'uncertain') continue
        if (
          t?.wall &&
          a.wall &&
          (budget -= a.wall.triangles * t.wall.triangles) >= 0 &&
          ['near', 'apart', 'touching'].includes(placementContact(moved, a.wall, r, t.wall, false).state)
        )
          continue
        pair.snap = undefined
        break
      }
    }
    return pair
  }
  function wallLabel(pair: Contact) {
    const distance = pair.gap && pair.gap < 0.01 ? '<0.01' : pair.gap?.toFixed(2)
    if (pair.state === 'touching') return 'Touching · separate pieces. Join needs overlap.'
    if (pair.state === 'overlapping') return 'Overlapping · these pieces pass into each other.'
    if (pair.state === 'near') return 'Near · ' + distance + ' mm apart.'
    return 'Apart · move within 3 mm to snap.'
  }
  const direction = el('slide-direction') as HTMLSelectElement
  const slide = el('slide') as HTMLButtonElement
  function displacement(p: Piece, pose: Piece) {
    return pose.position
      .map((x, i) => {
        const n = x - p.position[i]
        return Math.abs(n) < 1e-8
          ? ''
          : 'XYZ'[i] +
              ' ' +
              (n > 0 ? '+' : '') +
              (Math.abs(n) < 0.0001 ? n.toPrecision(2) : n.toFixed(4)) +
              ' mm'
      })
      .filter(Boolean)
      .join(', ')
  }
  function propose(p: Piece, q: Piece, pose: Piece, face: boolean, center?: Piece['position'], touching = 0) {
    const move = displacement(p, pose)
    const quality = face
      ? center
        ? 'Surface contact'
        : 'Touches target'
      : 'First contact only · gaps may remain'
    const note = quality + (touching ? ' · also touches ' + touching + ' nearby' : '')
    if (!move) {
      info.textContent = 'Touching within tolerance. ' + note + '. No move needed.'
      return
    }
    candidates = [
      {
        pose,
        target: q.id,
        center: center ?? pose.position,
        slide: { note, point: !!center, face },
      },
    ]
    show()
  }
  function measure(p: Piece, q: Piece, d: Direction, automatic: boolean) {
    const a = data.get(p.hash)
    if (!a || !data.has(q.hash)) {
      info.textContent = 'Wait for the original edge checks or reimport the source.'
      return
    }
    const targetBounds = envelope(q, data.get(q.hash)!)
    const nearby = host.pieces().filter((r) => {
      if (r.id === p.id || r.id === q.id) return false
      const b = data.get(r.hash)
      return !b || inPath(p, a, r, b, d, targetBounds)
    })
    if (nearby.length > 24) {
      info.textContent = 'Could not verify this many nearby pieces. Move unrelated pieces aside.'
      return
    }
    const worker = new Worker(new URL('./slide.worker.ts', import.meta.url), { type: 'module' })
    const timeout = setTimeout(() => fail('The full check timed out. Try a less crowded direction.'), 60000)
    function stop() {
      worker.terminate()
      clearTimeout(timeout)
      stopCheck = undefined
      el('hide-fit').hidden = true
      check.disabled = false
      slide.disabled = false
      message()
    }
    function fail(reason: string) {
      if (stopCheck !== stop) return
      stop()
      refresh()
      info.textContent = reason + ' Nothing moved.'
      message(reason, true)
    }
    stopCheck = stop
    el('hide-fit').hidden = false
    check.disabled = slide.disabled = touch.disabled = true
    delete info.dataset.contact
    info.textContent = 'Checking original triangles and the path past nearby pieces…'
    message('Checking slide · Esc to cancel')
    worker.onerror = () => fail('Could not verify the slide. Check both originals.')
    worker.onmessage = ({ data: r }) => {
      if (stopCheck !== stop) return
      if (!r.result) return fail(r.error || 'Could not verify the slide.')
      stop()
      refresh()
      const { pose, face, center, touching } = r.result
      propose(p, q, pose, face, center, touching)
    }
    const blobs = new Map<string, ReturnType<typeof host.read>>()
    async function source(piece: Piece) {
      if (!blobs.has(piece.hash)) blobs.set(piece.hash, host.read(piece.hash))
      const blob = await blobs.get(piece.hash)
      if (!blob) throw Error()
      return { piece, blob, name: host.name(piece) }
    }
    Promise.all([p, q, ...nearby].map(source))
      .then(([moving, target, ...nearby]) => {
        if (stopCheck === stop)
          worker.postMessage({ moving, target, nearby, direction: d, automatic } satisfies SlideJob)
      })
      .catch(() => fail('Could not load every original. Restore missing files.'))
  }
  direction.onchange = cancel
  slide.onclick = () => {
    const p = host.selected(),
      q = other()
    if (locked || !host.available() || !p || p.group || !q) return
    cancel()
    measure(p, q, direction.value as Direction, false)
  }
  touch.onclick = () => {
    const p = host.selected(),
      q = other()
    if (locked || !host.available() || !p || !q || current() || stopCheck) return
    const pair = walls(p, q, true)
    if (pair?.snap) propose(p, q, { ...p, position: pair.snap }, true)
    else refresh()
  }
  function refresh() {
    refreshControls()
    // Background analyses can finish in any order. They may enable a tool
    // but must not replace a completed full-source check with a coarse hint.
    if (
      !current() &&
      !stopCheck &&
      lastReport?.scene === host.pieces() &&
      lastReport.moving === host.selected()?.id &&
      lastReport.target === mate.value
    ) {
      info.textContent = lastReport.note
    }
  }
  function refreshControls() {
    const p = host.selected(),
      q = other()
    const group = p?.group
    ;(el('group') as HTMLButtonElement).disabled = !q || !!(p && members(p, q))
    ;(el('ungroup') as HTMLButtonElement).disabled = !group
    // An early click used to vanish: fits() has no candidates until both
    // originals are analysed. Explicit contact checks use a separate worker.
    const waiting = p && q && !group && (!data.has(p.hash) || !data.has(q.hash))
    const reason = waiting && (failed.get(p.hash) || failed.get(q.hash))
    match.disabled = !p || !q || !!group || !!waiting
    match.textContent = reason ? 'Fit unavailable' : waiting ? 'Reading edges…' : 'Find a fit'
    check.disabled = !q || !!current() || (!!stopCheck && check.textContent !== 'Cancel check')
    if (current() || stopCheck) return
    slide.disabled = !p || !q || !!group || !!waiting
    delete info.dataset.contact
    touch.hidden = touch.disabled = true
    el('match').hidden = false
    if (!p || !q) {
      info.textContent = 'Place two pieces to match their openings.'
      return
    }
    if (group) {
      info.textContent = 'Grouped · drag, turn or duplicate together. Ungroup for individual edits.'
      return
    }
    const a = data.get(p.hash),
      b = data.get(q.hash)
    if (!a || !b) {
      info.textContent = reason
        ? reason + ' You can still place the pieces by hand.'
        : 'Reading the original edges. Find a fit will be available when both checks finish.'
      return
    }
    const wall = walls(p, q, true)
    if (wall) {
      info.dataset.contact = wall.state
      info.textContent =
        wallLabel(wall) +
        (wall.snap
          ? ' Snap moves only this piece.'
          : wall.state === 'near' || wall.state === 'overlapping'
            ? ' No clear slide. Check nearby pieces.'
            : '')
      el('match').hidden = true
      touch.hidden = false
      touch.disabled = !wall.snap
      return
    }
    const { kind, gap } = clearance(p, q, a, b)
    info.textContent =
      kind === 'contact'
        ? 'Touching · trench floors aligned. Still two pieces.'
        : kind === 'gap'
          ? 'Gap of at least ' + gap.toFixed(3) + ' mm. Try Find a fit.'
          : kind === 'separated'
            ? 'Apart · drag closer or preview a slide.'
            : 'Possible overlap. Use Check contact or Find a fit.'
  }
  function schedule() {
    const hashes = new Set(
      host.pieces().length > 1 && host.selected() ? host.pieces().map((p) => p.hash) : [],
    )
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
    const finish = (terrain?: Terrain, reason = 'Could not read the original STL. Restore the file and reopen Studio.') => {
      if (ticket !== job) return
      ticket.stop()
      if (terrain) data.set(hash, terrain)
      else failed.set(hash, reason)
      refresh()
      schedule()
    }
    job = ticket
    const timer = setTimeout(() => finish(undefined, 'Edge check timed out. Try a smaller section.'), 60000)
    host
      .read(hash)
      .then((blob) => {
        if (ticket !== job) return
        if (!blob) return finish()
        worker = new Worker(new URL('./terrain.worker.ts', import.meta.url), { type: 'module' })
        worker.onmessage = (e) => finish(e.data.terrain,
          /checksum/i.test(e.data.error)
            ? 'Original checksum mismatch. Restore a verified backup.'
            : 'Could not analyse the STL. Check the source mesh or try a different file.')
        worker.onerror = () => finish(undefined, 'Edge check stopped. Reopen Studio to retry.')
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
    for (const hash of failed.keys()) if (!host.pieces().some((q) => q.hash === hash)) failed.delete(hash)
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
    if (locked || !p || !q || p.group) return
    cancel()
    candidates = fits(p, [q])
    show()
    if (current()) return
    const a = data.get(p.hash),
      b = data.get(q.hash)
    if (!a || !b) return
    if (a.ports.length || b.ports.length) {
      info.textContent =
        'No clear trench match. Check the openings and nearby pieces. A slide only checks contact.'
      return
    }
    const options = approach(p, a, q, b)
    if (options.length === 1) measure(p, q, options[0], true)
    else info.textContent = 'Line up the edges within 3 mm or choose a slide direction below.'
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
    const pair = { scene: host.pieces(), moving: p.id, target: q.id }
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
      lastReport = { ...pair, note: text }
      refresh()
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
            ? 'Overlap · ' + r.volume.toPrecision(4) + ' mm3. Move apart to keep pieces separate.'
            : r.kind === 'contact'
              ? r.face === false
                ? 'Touching within tolerance · first contact only. Gaps may remain.'
                : 'Touching · separate pieces.'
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
    const f = current()
    if (!f || !host.available()) return
    host.apply(f)
    if (f.slide && host.selected()?.position === f.pose.position) {
      lastReport = {
        scene: host.pieces(),
        moving: f.pose.id,
        target: f.target,
        note: f.slide.point
          ? 'Touching · ' + f.slide.note + '. Still separate.'
          : 'Touching · separate pieces. Join needs overlap.',
      }
      refresh()
    }
  }
  el('group').onclick = () => {
    if (host.available() && other()) host.group(other())
  }
  el('ungroup').onclick = () => {
    if (host.available()) host.group()
  }
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && (current() || stopCheck)) cancel()
  })
  return {
    render,
    message,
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
        message('Several pieces nearby · choose one in Match with', true)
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
        ? 'Preview · the openings meet at ' + best.center[2].toFixed(2) + ' mm.'
        : near.length
          ? 'Check contact after placing.'
          : 'Move closer to an opening.'
      if (best) message('Floors aligned · release to snap · Alt to move freely')
      else if (near.length) message('Near an edge · check for overlap · try Find a fit', true)
      return best
    },
  }
}
