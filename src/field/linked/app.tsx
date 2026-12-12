import { Foundry } from './Foundry'
import { Shelf } from './Shelf'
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
  const [intent, plan] = useState('review')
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
  const [view, frame] = useState<{ mode: 'iso' | 'focus' }>({ mode: 'iso' })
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
  function saveScene() {
    const data = JSON.parse(save(layout, refs))
    data.names = Object.fromEntries(layout.items.map((p) => [p.asset, refs.get(p.asset)!.name]))
    data.history = history
    while (JSON.stringify(data).length > 900000 && data.history.length)
      data.history = data.history.slice(1)
    const file = json(JSON.stringify(data))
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
    request('')
    frame({ mode: 'iso' })
    say('Reopened ' + next.items.length + ' placements.')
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
    const filename =
      (native ? 'edit' : 'part') + (gate.strict ? '-strict' : '-unqualified') + '.stl'
    download(filename, output)
    offer(native ? new File([output], filename) : undefined)
    record(
      JSON.stringify({
        ...receipt,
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
      if (file.name.toLowerCase().endsWith('.json')) {
        if (file.size > 2 * 1024 * 1024)
          throw Error('Scene exceeds Field Studio’s 2 MiB header limit.')
        const text = await file.text()
        signal.throwIfAborted()
        reopen(text)
        return
      }
      const all = new Map(assets)
      const files = [file, ...additional]
      for (const file of files) {
        const result = await job<DenseResult>(
          { kind: 'scan', name: file.name, blob: file },
          signal,
          (p) => say('Scanning original · ' + p + '%'),
        )
        signal.throwIfAborted()
        const { meta, preview } = result,
          id = sourceId(meta)
        if (expected && meta.hash !== expected)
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
        if (pending) {
          if (!JSON.parse(pending).field.items.some((p: Placement) => p.asset === id))
            throw Error('Wrong original. Choose the matching SHA-256 or stop relinking.')
          continue
        }
        const p = { id: uid(), asset: id, x: 0, y: 0, z: 0, scale: 1, angle: 0, mirrorX: false }
        commit({ ...layout, items: [...layout.items, p] }, [p.id], all)
        cache(all)
        frame({ mode: 'focus' })
        say('Source verified. Display is approximate; export uses the original.')
      }
      if (pending) {
        cache(all)
        reopen(pending, all)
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
        <b>FIELD STUDIO</b> / Linked originals
        <a href="../index.html" target="_blank" rel="noopener">
          Library ↗
        </a>
        <a href="../../foundry/index.html" target="_blank" rel="noopener">
          Iron Foundry ↗
        </a>
        <span>IRON COLOSSUS · mm · Z up</span>
      </header>
      <aside>
        <fieldset disabled={busy}>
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
          <Shelf
            place={(card) =>
              open(async () => {
                say('Loading original from the local shelf…')
                const response = await fetch('/field-source/' + card.hash + '.stl', {
                  signal: active.current?.signal,
                })
                if (!response.ok)
                  throw Error('Missing shelf original. Restore it or choose the STL manually.')
                const blob = await response.blob()
                if (blob.size !== card.size)
                  throw Error('Shelf file size changed. Check the original.')
                return new File([blob], card.file)
              }, card.hash)
            }
          />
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
            <button onClick={() => frame({ mode: 'focus' })} disabled={!first}>
              Focus
            </button>
          </section>
          <p>
            Save originals separately. Open a layout, then choose its STLs together to relink by
            SHA-256.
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
              {chosen.length === 1 && (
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
                </form>
              )}
              {chosen.length === 1 ? (
                <>
                  <p>
                    Source: {ref.facets.toLocaleString('en-US')} faces
                    <br />
                    Display: {previews.get(first.asset)!.indices.length / 3} faces
                  </p>
                  <code>{ref.hash}</code>
                  <label>
                    Export intent
                    <select value={intent} onChange={(e) => plan(e.target.value)}>
                      <option value="review">Review · allow unqualified parts</option>
                      <option value="strict">Strict support-free only</option>
                      <option value="supported">Conventional supports · check in slicer</option>
                      <option value="assembly">Separate assembly · check each part</option>
                    </select>
                  </label>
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
                        const { output, receipt } = await processOriginal(
                          assets.get(first.asset)!.master,
                          recipe(first, ref),
                          form,
                          signal,
                          say,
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
