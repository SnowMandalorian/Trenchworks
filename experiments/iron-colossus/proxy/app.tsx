import { useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Stage } from '../../../src/field/Stage'
import { checkBudget, empty, rotate, type Preview } from '../../../src/field/model'
import { job } from '../../../src/field/io'
import type { DenseResult } from '../../../src/foundry/dense'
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
const initial: Layout = { ...empty(), width: 320, height: 280, grid: 5, items: [] }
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
    set(next)
    select(ids)
    record('')
    say('Layout changed. Save the layout before closing.')
  }
  async function perform(fn: (signal: AbortSignal) => Promise<void>) {
    if (active.current) return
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
  async function open(file: File) {
    await perform(async (signal) => {
      if (file.name.toLowerCase().endsWith('.json')) {
        if (file.size > 2 * 1024 * 1024)
          throw Error('Scene exceeds Field Studio’s 2 MiB header limit.')
        const next = restore(await file.text(), refs)
        signal.throwIfAborted()
        commit(next, [])
        frame({ mode: 'iso' })
        say('Reopened ' + next.items.length + ' placements.')
        return
      }
      const result = await job<DenseResult>(
        { kind: 'scan', name: file.name, blob: file },
        signal,
        (p) => say('Scanning original · ' + p + '%'),
      )
      signal.throwIfAborted()
      const { meta, preview } = result,
        id = sourceId(meta)
      if (!preview.indices.length) throw Error('No usable preview faces.')
      const all = new Map(assets)
      if (!all.has(id)) {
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
      const p = { id: uid(), asset: id, x: 0, y: 0, z: 0, scale: 1, angle: 0, mirrorX: false }
      commit({ ...layout, items: [...layout.items, p] }, [p.id], all)
      cache(all)
      frame({ mode: 'focus' })
      say('Source verified. Display is approximate; export uses the original.')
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
        <b>IRON COLOSSUS</b> / Placement lab <span>Experiment · mm · Z up</span>
      </header>
      <aside>
        <fieldset disabled={busy}>
          <label className="picker">
            Open original STL or layout
            <input
              type="file"
              accept=".stl,.json"
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (file) void open(file)
              }}
            />
          </label>
          <section>
            <button onClick={() => download('layout.colossus.json', json(save(layout, refs)))}>
              Save layout
            </button>
            <button onClick={() => frame({ mode: 'iso' })}>Fit board</button>
            <button onClick={() => frame({ mode: 'focus' })} disabled={!first}>
              Focus
            </button>
          </section>
          <p>Keep originals separately. Reopen them before loading a saved layout.</p>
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
                          download('part-unqualified.stl', data.output)
                          record(JSON.stringify(data.receipt))
                          say(
                            'Baked ' +
                              data.receipt.facets +
                              ' original faces. Not checked for print.',
                          )
                        })
                      }
                    >
                      Bake one STL
                    </button>
                  </section>
                </>
              ) : (
                <p>
                  Drag the group or rotate about its mean XY. Ungroup and select one part for
                  individual export.
                </p>
              )}
            </>
          )}
          {receipt && (
            <button onClick={() => download('last-bake.json', json(receipt))}>
              Save last bake receipt
            </button>
          )}
        </fieldset>
        {busy && <button onClick={() => active.current?.abort()}>Cancel</button>}
        <output role="status">{status}</output>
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
        Each export is a separate, unqualified part in world coordinates. No fusion, support, fit or
        print checks.
      </footer>
    </main>
  )
}
createRoot(document.getElementById('app')!).render(<App />)
