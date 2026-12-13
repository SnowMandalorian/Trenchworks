import { Foundry } from './Foundry'
import { fetchOriginal, Shelf } from './Shelf'
import { batches, archive } from './pack'
import { Workspaces } from '../../Workspaces'
import type { Card } from '../model'
import { qualify, processOriginal } from './native'
import { original, referenceStore, references } from '../references'
import type { Reference } from '../../foundry/dense'
import { useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Stage } from '../../field/Stage'
import { validate, checkBudget, empty, rotate, type Preview } from '../../field/model'
import { job } from '../../field/io'
import type { DenseResult } from '../../foundry/dense'
import type { bake, BakeJob, Master } from './bake'
import {
  batchKey,
  check,
  expand,
  previewOf,
  recipe,
  restore,
  save,
  sourceId,
  type Layout,
  type Placement,
} from './model'
import './style.css'

type Asset = { master: Master; front: Preview; reflected: Preview }
const initial: Layout = { ...empty(), width: 360, height: 240, grid: 0, items: [] }
const uid = () => crypto.randomUUID()
function download(name: string, b: Blob) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(b)
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 60000)
}
function json(text: string) {
  return new Blob([text], { type: 'application/json' })
}
function run(request: BakeJob, signal: AbortSignal, progress: (n: number) => void) {
  return new Promise<Awaited<ReturnType<typeof bake>>>((resolve, reject) => {
    signal.throwIfAborted()
    const w = new Worker(new URL('./bake.worker.ts', import.meta.url), { type: 'module' })
    const release = () => {
      w.terminate()
      signal.removeEventListener('abort', stop)
    }
    const fail = (e: unknown) => {
      release()
      reject(e)
    }
    const stop = () => fail(Error('Cancelled.'))
    signal.addEventListener('abort', stop, { once: true })
    w.onerror = (e) => fail(Error(e.message || 'Bake worker failed.'))
    w.onmessageerror = () => fail(Error('Unreadable worker response.'))
    w.onmessage = ({ data }) => {
      if (data.progress !== undefined) return progress(data.progress)
      if (data.error) return fail(Error(data.error))
      release()
      resolve(data.value)
    }
    try {
      w.postMessage(request)
    } catch (e) {
      fail(e)
    }
  })
}

function App() {
  const [history, remember] = useState<Layout[]>([])
  const [stored, list] = useState<Reference[]>([])
  const [edited, offer] = useState<File>()
  const [intent, plan] = useState('strict')
  const [rows, mount] = useState<Card[] | null>(null)
  const [scenes, examples] = useState<{ title: string; layout: object }[]>([])
  const [owned, confirmRights] = useState(false)
  const [base, includeBase] = useState(false)
  useEffect(() => {
    fetch('/field-shelf.json')
      .then(async (r) => {
        if (!r.ok || !r.headers.get('content-type')?.includes('json')) return []
        const cards: Card[] = await r.json()
        return cards.filter((c) => /^[a-f0-9]{64}$/.test(c.hash))
      })
      .then(mount)
      .catch(() => say('Library unavailable. Reload before processing.'))
    fetch('/field-scenes.json')
      .then((r) => r.json())
      .then((data) => {
        if (Array.isArray(data)) examples(data)
      })
      .catch(() => {})
  }, [])
  const catalog = useMemo(() => new Map(rows?.map((c) => [c.hash, c])), [rows])
  function permitted(hash: string) {
    if (!rows) throw Error('Wait for library verification.')
    const c = catalog.get(hash)
    if (c && !c.allowed) throw Error('Preview only · ' + (c.reason || 'Unverified source terms.'))
    if (!c && !owned) throw Error('Confirm permission for your own files before processing.')
    return c || { hash, licence: 'Permission confirmed by user for this operation' }
  }
  async function loadStored(r: Reference) {
    try {
      const db = await referenceStore()
      try {
        await open(new File([await original(db, r)], r.name), r.hash)
      } finally {
        db.close()
      }
    } catch (e) {
      say(String(e))
    }
  }
  useEffect(() => {
    const query = new URLSearchParams(location.hash.slice(1))
    const transfer = query.get('transfer')
    const channel = transfer ? new BroadcastChannel(transfer) : null
    if (channel) {
      channel.onmessage = ({ data }) => {
        channel.close()
        if (data.file instanceof File) void open(data.file, data.hash)
      }
      channel.postMessage('ready')
    }
    referenceStore()
      .then(async (db) => {
        try {
          const rows = await references(db)
          list(rows)
          const prior = rows.find((r) => r.hash === query.get('source'))
          if (prior) await loadStored(prior)
        } finally {
          db.close()
        }
      })
      .catch(() => say('Local library unavailable. Select an original file.'))
    if (location.hash) window.history.replaceState(null, '', location.pathname)
    return () => channel?.close()
  }, [])
  const [pending, request] = useState('')
  const [layout, set] = useState(initial)
  const [selection, select] = useState<string[]>([])
  const [assets, cache] = useState(new Map<string, Asset>())
  const [status, say] = useState('Open a binary STL to start. The source stays on your device.')
  const [receipt, record] = useState('')
  const [busy, lock] = useState(false)
  const active = useRef<AbortController | null>(null)
  const [view, frame] = useState<{ mode: 'iso' | 'focus' | 'top' }>({ mode: 'iso' })
  const refs = useMemo(() => new Map([...assets].map(([id, a]) => [id, a.master.meta])), [assets])
  const chosen = layout.items.filter((p) => selection.includes(p.id))
  const first = chosen[0],
    ref = first && refs.get(first.asset)
  const previews = useMemo(
    () =>
      new Map(
        [...assets].flatMap(
          ([id, a]) =>
            [
              [id, a.front],
              ['reflected:' + id, a.reflected],
            ] as [string, Preview][],
        ),
      ),
    [assets],
  )
  const display = { ...layout, items: layout.items.map((p) => ({ ...p, asset: batchKey(p) })) }
  // Never put ephemeral display keys into a saved layout or a bake job.
  function commit(next: Layout, ids: string[], all = assets) {
    const catalog = new Map([...all].map(([id, a]) => [id, a.master.meta]))
    const budget = new Map([...all].map(([id, a]) => [id, a.front]))
    check(next, catalog)
    checkBudget(next, budget)
    remember([...history.slice(-49), layout])
    set(next)
    select(ids)
    offer(undefined)
    record('')
    say('Layout changed. Save the layout before closing.')
  }
  async function perform(fn: (signal: AbortSignal) => Promise<void>) {
    if (active.current) return
    record('')
    offer(undefined)
    const controller = new AbortController()
    active.current = controller
    lock(true)
    try {
      await fn(controller.signal)
    } catch (e) {
      say(controller.signal.aborted ? 'Cancelled. Previous layout preserved.' : String(e))
    } finally {
      active.current = null
      lock(false)
    }
  }
  function serialize() {
    const data = JSON.parse(save(layout, refs))
    data.names = Object.fromEntries(layout.items.map((p) => [p.asset, refs.get(p.asset)!.name]))
    data.history = history
    data.foundation = base
    data.credits = [...new Set(layout.items.map((p) => p.asset))]
      .map((id) => catalog.get(id.slice(7)))
      .filter(Boolean)
    while (JSON.stringify(data).length > 900000 && data.history.length)
      data.history = data.history.slice(1)
    return JSON.stringify(data)
  }
  function saveScene() {
    const file = json(serialize())
    if (file.size > 2 * 1024 ** 2) return say('Scene too large. Reduce placements before saving.')
    download('layout.colossus.json', file)
  }
  function reopen(text: string, all = assets) {
    const data = JSON.parse(text)
    const catalog = new Map([...all].map(([id, a]) => [id, a.master.meta]))
    if (data?.format !== 'colossus-layout/1' || data.units !== 'mm' || data.up !== 'Z')
      throw Error('Select a saved linked layout.')
    validate(data.field)
    const past: Layout[] = Array.isArray(data.history) ? data.history.slice(-50) : []
    const missing = data.field.items.find((p: Placement) => !catalog.has(p.asset))
    if (missing) {
      request(text)
      say(
        'Missing original · choose ' +
          String(data.names?.[missing.asset] ?? 'binary STL') +
          ' · ' +
          missing.asset,
      )
      return
    }
    const next = restore(text, catalog)
    const restored = past
      .filter((f) => f.items.every((p) => catalog.has(p.asset)))
      .map((f) => restore(JSON.stringify({ ...data, field: f, history: undefined }), catalog))
    commit(next, [], all)
    remember(restored)
    includeBase(data.foundation === true)
    request('')
    frame({ mode: 'iso' })
    say('Reopened ' + next.items.length + ' placements. For scenery with overhangs, choose Allow supports before exporting the ZIP.')
  }
  async function pack(signal: AbortSignal) {
    const text = serialize()
    if (json(text).size > 2 * 1024 ** 2) throw Error('Layout exceeds 2 MiB.')
    const groups = batches(layout)
    let total = 0
    for (const [p] of groups) {
      const { meta } = assets.get(p.asset)!.master
      permitted(meta.hash)
      if (meta.facets > 600000)
        throw Error(meta.name + ' exceeds the 600,000-face plate check. Use individual inspection.')
      total += meta.size
    }
    if (total > 96 * 1024 ** 2)
      throw Error('Assembly exceeds 96 MiB of distinct parts. Split into smaller layouts.')
    const parts = []
    let supported = 0
    for (const group of groups) {
      const p = group[0],
        master = assets.get(p.asset)!.master
      const label = parts.length + 1 + ' / ' + groups.length + ' · ' + master.meta.name
      try {
        const { low, high } = master.meta
        // Avoid moving fine details to a less precise float32 range. Slicers centre each STL.
        const x = (low[0] + high[0]) * p.scale * (p.mirrorX ? -0.5 : 0.5)
        const y = (low[1] + high[1]) * p.scale * 0.5
        const { output, receipt } = await run(
          { master, plate: true, placement: { ...p, x, y, z: 0, angle: 0 } },
          signal,
          (n) => say(label + ' · ' + n + '%'),
        )
        say(label + ' · checking topology and supports…')
        const gate = await qualify(output, receipt.sha256, signal)
        if (!gate.topology || (!gate.strict && intent === 'strict')) throw Error(gate.reason)
        if (!gate.strict) supported++
        const name: string =
          String(parts.length + 1).padStart(2, '0') +
          '-' +
          master.meta.name.replace(/[^a-z0-9_-]/gi, '_').slice(0, 55) +
          '-x' +
          group.length +
          (gate.strict ? '-strict' : '-support-review') +
          '.stl'
        parts.push({
          name,
          output,
          sha256: receipt.sha256,
          source: permitted(master.meta.hash),
          transform: receipt.recipe,
          bedRoundoffMm: receipt.bedRoundoffMm,
          gate,
          copies: group.length,
          placements: group,
        })
      } catch (e) {
        throw Error(label + ' · ' + String(e) + ' No ZIP written.')
      }
    }
    say('Checking foundation and packaging separate parts…')
    const manifest = {
      format: 'trenchworks-assembly/1',
      units: 'mm',
      sliced: false,
      printed: false,
      parts: parts.map(({ output, ...part }) => part),
    }
    const zip = await archive(
      {
        manifest,
        parts,
        layout: text,
        base: base ? { width: layout.width, height: layout.height } : null,
      },
      signal,
    )
    signal.throwIfAborted()
    download(supported ? 'assembly-support-review.zip' : 'assembly-strict.zip', zip)
    say(
      parts.length +
        ' distinct parts · ' +
        supported +
        ' need support review. Slice each separately. Check fit before printing.',
    )
  }
  async function publish(
    output: Blob,
    hash: string,
    receipt: object,
    signal: AbortSignal,
    native = false,
  ) {
    say('Checking serialized STL and SHA-256…')
    const gate = await qualify(output, hash, signal)
    signal.throwIfAborted()
    if (intent === 'strict' && !gate.strict) throw Error('Strict export blocked. ' + gate.reason)
    if (!gate.strict && intent !== 'review' && !gate.topology)
      throw Error('Export blocked. ' + gate.reason)
    const filename =
      (native ? 'edit' : 'part') + (gate.strict ? '-strict' : '-unqualified') + '.stl'
    download(filename, output)
    offer(native ? new File([output], filename) : undefined)
    record(
      JSON.stringify({
        ...receipt,
        sourceCredit: permitted(ref!.hash),
        status: gate.strict ? 'strict digital pass' : 'unqualified',
        gate,
        assembly: 'Separate component',
        supportPlan: intent,
        slicerVerified: false,
      }),
    )
    say(
      gate.strict
        ? 'Strict support-free digital checks passed. Inspect in slicer before printing.'
        : 'Unqualified · ' +
            gate.reason +
            ' Review geometry before considering conventional supports.',
    )
  }
  async function open(
    source: File | (() => Promise<File>),
    expected?: string,
    additional: File[] = [],
  ) {
    await perform(async (signal) => {
      const file = typeof source === 'function' ? await source() : source
      signal.throwIfAborted()
      const all = new Map(assets)
      let relink = pending
      let files: (File | Card)[] = [file, ...additional]
      if (file.name.toLowerCase().endsWith('.json')) {
        if (file.size > 2 * 1024 * 1024)
          throw Error('Scene exceeds Field Studio’s 2 MiB header limit.')
        const text = await file.text()
        signal.throwIfAborted()
        const data = JSON.parse(text)
        if (data?.format !== 'colossus-layout/1' || data.units !== 'mm' || data.up !== 'Z')
          throw Error('Choose a linked layout.')
        validate(data.field)
        relink = text
        files = []
        const ids = new Set<string>(data.field.items.map((p: Placement) => p.asset))
        for (const id of ids) {
          if (all.has(id)) continue
          const card = catalog.get(id.slice(7))
          if (card && id === 'sha256-' + card.hash) files.push(card)
        }
        if (files.reduce((n, f) => n + f.size, 0) > 512 * 1024 ** 2)
          throw Error('Automatic relink exceeds 512 MiB. Load fewer sources or split the layout.')
      }
      for (const input of files) {
        let file: File
        if (input instanceof File) file = input
        else {
          say('Relinking ' + input.file + '…')
          try {
            file = await fetchOriginal(input, signal)
          } catch {
            signal.throwIfAborted()
            continue
          }
        }
        const result = await job<DenseResult>(
          { kind: 'scan', name: file.name, blob: file },
          signal,
          (p) => say('Scanning original · ' + p + '%'),
        )
        signal.throwIfAborted()
        const { meta, preview } = result,
          id = sourceId(meta)
        const required = input instanceof File ? expected : input.hash
        if (required && meta.hash !== required)
          throw Error('Retained original hash mismatch. Reopen the file from disk.')
        if (!preview.indices.length) throw Error('No usable preview faces.')
        if (all.has(id)) {
          const previous = all.get(id)!
          all.set(id, { ...previous, master: { kind: 'original', meta, file } })
        } else {
          const bytes = (x: Preview) => x.positions.byteLength + x.indices.byteLength
          const cacheBytes = [...all.values()].reduce(
            (n, a) => n + bytes(a.front) + bytes(a.reflected),
            0,
          )
          if (cacheBytes + 2 * bytes(preview) > 96 * 1024 ** 2)
            throw Error('Field Studio preview budget reached. Save, then reload a smaller set.')
          all.set(id, {
            master: { kind: 'original', meta, file },
            front: previewOf(meta, preview, false),
            reflected: previewOf(meta, preview, true),
          })
        }
        if (relink) {
          if (!JSON.parse(relink).field.items.some((p: Placement) => p.asset === id))
            throw Error('Wrong original. Choose the matching SHA-256 or stop relinking.')
          continue
        }
        const p = { id: uid(), asset: id, x: 0, y: 0, z: 0, scale: 1, angle: 0, mirrorX: false }
        commit({ ...layout, items: [...layout.items, p] }, [p.id], all)
        cache(all)
        frame({ mode: 'focus' })
        say('Source verified. Display is approximate; export uses the original.')
      }
      if (relink) {
        cache(all)
        reopen(relink, all)
      }
    })
  }
  function change(items: Placement[], ids = selection) {
    try {
      commit({ ...layout, items }, ids)
    } catch (e) {
      say(String(e))
    }
  }
  function edit(fn: (p: Placement) => Placement, ids = selection) {
    change(
      layout.items.map((p) => (ids.includes(p.id) ? fn(p) : p)),
      ids,
    )
  }
  function duplicate() {
    const groups = new Map<string, string>()
    const copies = chosen.map((p) => {
      if (p.group && !groups.has(p.group)) groups.set(p.group, uid())
      return { ...p, id: uid(), x: p.x + 35, group: p.group ? groups.get(p.group) : undefined }
    })
    change(
      [...layout.items, ...copies],
      copies.map((p) => p.id),
    )
  }
  function turn() {
    const turned = new Map(rotate(chosen, 90).map((p) => [p.id, p]))
    edit((p) => ({ ...p, ...turned.get(p.id) }))
  }
  function apply(data: FormData) {
    const scale = Number(data.get('scale')),
      yaw = Number(data.get('angle')) - first.angle
    const offsets = ['x', 'y', 'z'].map((k) => Number(data.get(k)) - first[k as 'x' | 'y' | 'z'])
    const turned = new Map(rotate(chosen, yaw).map((p) => [p.id, p]))
    edit((p) => {
      const q = turned.get(p.id)!
      return {
        ...p,
        x: q.x + offsets[0],
        y: q.y + offsets[1],
        z: q.z + offsets[2],
        angle: q.angle,
        scale: p.scale * (scale / first.scale),
      }
    })
  }
  return (
    <main>
      <header>
        <b>TRENCHWORKS</b> / Scenic Studio <Workspaces active="studio" />
        <span>Linked originals · mm · Z up</span>
      </header>
      <aside>
        <fieldset disabled={busy}>
          <Shelf
            rows={rows ?? []}
            place={(card) =>
              open(() => {
                say('Loading ' + card.file + '…')
                return fetchOriginal(card, active.current!.signal)
              }, card.hash)
            }
          />
          <label className="picker">
            Open original STL or layout
            <input
              type="file"
              multiple={!!pending}
              accept=".stl,.json"
              onChange={(e) => {
                const [file, ...more] = Array.from(e.target.files ?? [])
                e.target.value = ''
                if (file) void open(file, undefined, more)
              }}
            />
          </label>
          {stored.length > 0 && (
            <select
              aria-label="Retained originals"
              value=""
              onChange={(e) => {
                const r = stored.find((r) => r.hash === e.target.value)
                if (r) void loadStored(r)
              }}
            >
              <option value="">Choose retained original…</option>
              {stored.map((r) => (
                <option key={r.hash} value={r.hash}>
                  {r.name} · {r.hash.slice(0, 8)}
                </option>
              ))}
            </select>
          )}
          <details>
            <summary>
              Board · {layout.width} × {layout.height} mm
            </summary>
            <form
              key={[layout.width, layout.height, layout.grid].join()}
              onSubmit={(e) => {
                e.preventDefault()
                const data = new FormData(e.currentTarget)
                try {
                  commit(
                    {
                      ...layout,
                      width: Number(data.get('width')),
                      height: Number(data.get('height')),
                      grid: Number(data.get('grid')),
                    },
                    selection,
                  )
                  frame({ mode: 'iso' })
                } catch (error) {
                  say(String(error))
                }
              }}
            >
              {(['width', 'height', 'grid'] as const).map((key) => (
                <label key={key}>
                  {key}
                  <input
                    name={key}
                    type="number"
                    min={key === 'grid' ? 0 : 1}
                    max={20000}
                    step="any"
                    required
                    defaultValue={layout[key]}
                  />
                </label>
              ))}
              <button>Resize board</button>
              <small>Grid 0 allows free movement.</small>
            </form>
          </details>
          <section>
            <button onClick={saveScene}>Save layout</button>
            <button
              disabled={!history.length}
              onClick={() => {
                try {
                  commit(history[history.length - 1], [])
                  remember(history.slice(0, -1))
                } catch (e) {
                  say(String(e))
                }
              }}
            >
              Undo
            </button>
            <button onClick={() => frame({ mode: 'iso' })}>Fit board</button>
            <button onClick={() => frame({ mode: 'top' })}>Top</button>
            <button onClick={() => frame({ mode: 'focus' })} disabled={!first}>
              Focus
            </button>
          </section>
          <p>
            Shelf files relink by SHA-256. Keep other originals and edited copies beside the layout.
          </p>
          {pending && (
            <button
              onClick={() => {
                request('')
                say('Relinking stopped.')
              }}
            >
              Stop relinking
            </button>
          )}
          <h2>
            {layout.items.length} {layout.items.length === 1 ? 'placement' : 'placements'} ·{' '}
            {assets.size} {assets.size === 1 ? 'source' : 'sources'}
          </h2>
          <div className="list">
            {layout.items.map((p, i) => (
              <button
                key={p.id}
                aria-pressed={selection.includes(p.id)}
                onClick={(e) => select(expand(layout, e.shiftKey ? [...selection, p.id] : [p.id]))}
              >
                {i + 1}. {refs.get(p.asset)?.name} {p.group ? ' · group' : ''}
                {p.mirrorX ? ' · mirrored' : ''}
              </button>
            ))}
          </div>
          <section>
            <button disabled={!assets.size} onClick={() => select(layout.items.map((p) => p.id))}>
              Select all
            </button>
            <button
              disabled={chosen.length < 2}
              onClick={() => {
                const group = uid()
                edit((p) => ({ ...p, group }))
              }}
            >
              Group
            </button>
            <button
              disabled={!chosen.some((p) => p.group)}
              onClick={() => edit((p) => ({ ...p, group: undefined }))}
            >
              Ungroup
            </button>
          </section>
          {layout.items.length > 0 && (
            <div className="export">
              <label>
                Export intent
                <select value={intent} onChange={(e) => plan(e.target.value)}>
                  <option value="strict">Strict support-free only</option>
                  <option value="supported">Allow supports · slicer review</option>
                  <option value="review">Single STL · allow unqualified review</option>
                </select>
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={owned}
                  onChange={(e) => confirmRights(e.target.checked)}
                />{' '}
                I have permission to edit files I supply.
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={base}
                  onChange={(e) => includeBase(e.target.checked)}
                />{' '}
                Include split base + loose key in ZIP
              </label>
              {base && (
                <small>4 mm base · centre seam · 80–490 × 60–245 mm. Artwork stays separate.</small>
              )}
              <button disabled={!!pending || intent === 'review'} onClick={() => perform(pack)}>
                Export assembly ZIP
              </button>
              <small>
                One STL per variant, grounded within 0.00001 mm. Centre each in the slicer. Check
                overlaps and supports.
              </small>
            </div>
          )}
          {ref && (
            <>
              <h2>{chosen.length} selected</h2>
              <section>
                <button onClick={duplicate}>Duplicate</button>
                <button onClick={turn}>Rotate 90°</button>
                <button onClick={() => edit((p) => ({ ...p, mirrorX: !p.mirrorX }))}>
                  Mirror X
                </button>
                <button
                  onClick={() =>
                    change(
                      layout.items.filter((i) => !selection.includes(i.id)),
                      [],
                    )
                  }
                >
                  Remove
                </button>
              </section>
              {chosen.length > 0 && (
                <form
                  key={JSON.stringify(first)}
                  onSubmit={(e) => {
                    e.preventDefault()
                    apply(new FormData(e.currentTarget))
                  }}
                >
                  {(['x', 'y', 'z', 'angle', 'scale'] as const).map((k) => (
                    <label key={k}>
                      {k === 'angle' ? 'Yaw °' : k.toUpperCase()}
                      <input name={k} type="number" step="any" defaultValue={first[k]} required />
                    </label>
                  ))}
                  <button>Apply</button>
                  {chosen.length > 1 && (
                    <small>
                      XYZ offsets use the first part. Yaw rotates about the group centre. Scale
                      changes each part locally.
                    </small>
                  )}
                </form>
              )}
              {chosen.length === 1 ? (
                <>
                  <p>
                    {catalog.get(ref.hash)?.title || ref.name} ·{' '}
                    {catalog.get(ref.hash)?.licence ||
                      (catalog.has(ref.hash) ? 'Preview only' : 'Local import')}
                    <br />
                    {ref.high
                      .map((x, i) => ((x - ref.low[i]) * first.scale).toFixed(1))
                      .join(' × ')}{' '}
                    mm before yaw
                    <br />
                    {ref.degenerate > 0 && (
                      <strong>
                        {ref.degenerate} zero-area triangles. Use a checked repair copy.
                        <br />
                      </strong>
                    )}
                    Source: {ref.facets.toLocaleString('en-US')} faces
                    <br />
                    Display: {previews.get(first.asset)!.indices.length / 3} faces
                  </p>
                  <code>{ref.hash}</code>
                  <section>
                    <button
                      onClick={() =>
                        download('transform.json', json(JSON.stringify(recipe(first, ref))))
                      }
                    >
                      Save native recipe
                    </button>
                    <button
                      className="accent"
                      onClick={() =>
                        perform(async (signal) => {
                          permitted(ref.hash)
                          const data = await run(
                            { master: assets.get(first.asset)!.master, placement: first },
                            signal,
                            (n) => say('Transforming original · ' + n + '%'),
                          )
                          signal.throwIfAborted()
                          await publish(data.output, data.receipt.sha256, data.receipt, signal)
                        })
                      }
                    >
                      Bake one STL
                    </button>
                  </section>
                  <Foundry
                    key={first.id}
                    submit={(form) =>
                      perform(async (signal) => {
                        permitted(ref.hash)
                        const { output, receipt } = await processOriginal(
                          assets.get(first.asset)!.master,
                          recipe(first, ref),
                          form,
                          signal,
                          say,
                          permitted,
                        )
                        await publish(output, receipt.output.sha256, receipt, signal, true)
                      })
                    }
                  />
                </>
              ) : (
                <p>
                  Drag the group or rotate about its mean XY. Ungroup and select one part for
                  individual export.
                </p>
              )}
            </>
          )}
          {edited && !pending && (
            <button onClick={() => void open(edited)}>Place edited copy</button>
          )}
          {receipt && (
            <button onClick={() => download('last-bake.json', json(receipt))}>
              Save last bake receipt
            </button>
          )}
        </fieldset>
        <output role="status">
          {busy && <button onClick={() => active.current?.abort()}>Cancel</button>} {status}
        </output>
      </aside>
      <article>
        <Stage
          field={display}
          selection={selection}
          previews={previews}
          busy={busy}
          view={view}
          onMove={(ids, dx, dy) =>
            edit((p) => ({ ...p, x: p.x + dx, y: p.y + dy }), expand(layout, ids))
          }
          onSelect={(ids) => select(expand(layout, ids))}
          onDrop={(dt) => {
            const f = dt.files[0]
            if (f) void open(f)
          }}
          drawing={false}
          onLine={() => {}}
        />
        {!layout.items.length && !busy && !pending && rows && (
          <div className="welcome">
            <h1>Build a scene</h1>
            Browse terrain or drop a binary STL here. For modular trenches, choose Tile editor in
            Workspaces.
            {scenes.length > 0 && (
              <>
                <h2>Open an editable example</h2>
                <div className="samples">
                  {scenes.slice(0, 4).map((scene, i) => (
                    <button
                      key={i}
                      onClick={() =>
                        void open(new File([JSON.stringify(scene.layout)], 'example.json'))
                      }
                    >
                      <img alt="" src={'/field-scene-' + i + '.png'} />
                      <strong>{scene.title}</strong>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        )}
        <div className="note">
          Display only · Drag to move · Shift-click to select · Scroll to zoom
        </div>
      </article>
      <footer>
        Separate assembly parts · Strict checks apply to individual files only. Conventional
        supports, fit and adhesion require slicer review.
      </footer>
    </main>
  )
}
createRoot(document.getElementById('app')!).render(<App />)
