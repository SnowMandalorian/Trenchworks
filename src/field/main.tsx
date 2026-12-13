import { Workspaces } from '../Workspaces'
import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Anvil,
  Undo2,
  Redo2,
  FolderOpen,
  Upload,
  Download,
  Box,
  Layers,
  Copy,
  Trash2,
  RotateCw,
  Search,
  Scissors,
  Focus,
  Plus,
  ChevronRight,
  X,
} from 'lucide-react'
import { openLibrary, type Asset, type Library, type Entry } from '../foundry/library'
import { History } from '../foundry/scene'
import { type Mesh, digest, MAX_BYTES, MAX_FACES } from '../foundry/mesh'
import { run, batch } from '../foundry/client'
import { Viewport } from '../foundry/Viewport'
import { referenceStore, references, original, retain } from './references'
import type { Reference } from '../foundry/dense'
import {
  line,
  checkBudget,
  empty,
  snap,
  validate,
  rotate,
  repeat,
  toWorkshop,
  type Field,
  type Item,
  type Card,
  type Preview,
} from './model'
import { job, bundle, envelope } from './io'
import { Stage } from './Stage'
import './style.css'
const db = openLibrary(),
  refs = referenceStore()
const key = 'iron-field/autosave'
const manual = 'iron-field/'
const workshop = '../foundry/index.html'
const fmt = (a: number[]) => a.map((v) => Number(v.toFixed(2))).join(' × ')
function save(name: string, b: Blob) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(b)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 60000)
}
type DenseView = { meta: Reference; preview: Mesh; card?: Card }
type Task = (lib: Library, signal: AbortSignal) => Promise<string>
function NumberBox({
  title,
  value,
  change,
  step = 1,
}: {
  title: string
  value: number
  change: (v: number) => void
  step?: number
}) {
  return (
    <label>
      {title}
      <input
        key={value}
        type="number"
        step={step}
        defaultValue={+value.toFixed(4)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
        }}
        onBlur={(e) => {
          const v = e.target.valueAsNumber
          if (Number.isFinite(v) && v !== +value.toFixed(4)) change(v)
          e.target.value = String(+value.toFixed(4))
        }}
      />
    </label>
  )
}
function App() {
  const history = useRef(new History(empty())).current
  const [field, set] = useState(history.current),
    [ids, select] = useState<string[]>([])
  const meshes = useRef(new Map<string, Preview>()).current
  const [assets, list] = useState<Asset[]>([]),
    [shelf, mount] = useState<Card[]>([]),
    [dense, remember] = useState<Reference[]>([])
  const [detail, inspect] = useState<DenseView>(),
    [status, say] = useState('Opening local library…'),
    [busy, lock] = useState(true)
  const [view, show] = useState<{ mode: 'iso' | 'top' | 'focus' }>({ mode: 'iso' })
  const [query, search] = useState(''),
    [tab, browse] = useState('Shelf'),
    [category, filter] = useState('All sets'),
    [limit, more] = useState(48)
  const [name, title] = useState('Untitled field'),
    [error, warn] = useState(false)
  const [tool, mode] = useState<'move' | 'draw' | 'swap'>('move'),
    [spacing, space] = useState(100),
    [offset, turn] = useState(0)
  const ctrl = useRef<AbortController | null>(null)
  const [gapX, pitchX] = useState(200),
    [gapY, pitchY] = useState(100),
    [cols, across] = useState(4),
    [rows, along] = useState(1)
  const selected = field.items.filter((n) => ids.includes(n.id)),
    first = selected[0]
  const byId = new Map(assets.map((a) => [a.id, a])),
    asset = first && byId.get(first.asset)
  function fail(e: unknown) {
    warn(true)
    say(String(e))
  }
  function attempt(fn: () => void) {
    try {
      warn(false)
      fn()
    } catch (e) {
      fail(e)
    }
  }
  async function task(fn: Task) {
    if (ctrl.current) return
    const c = (ctrl.current = new AbortController())
    lock(true)
    warn(false)
    say('Working…')
    try {
      say(await fn(await db, c.signal))
    } catch (e) {
      fail(c.signal.aborted ? 'Cancelled. Completed imports are kept.' : e)
    } finally {
      ctrl.current = null
      lock(false)
    }
  }
  async function reload(lib: Library) {
    const rows = await lib.list()
    list(rows)
    return rows
  }
  async function prepare(lib: Library, a: Asset, signal: AbortSignal) {
    if (meshes.has(a.id)) return
    say('Preparing ' + a.title)
    const preview = await job<Preview>(
      { kind: 'preview', blob: await lib.file(a), asset: a },
      signal,
    )
    let bytes = preview.positions.byteLength + preview.indices.byteLength
    for (const m of meshes.values()) bytes += m.positions.byteLength + m.indices.byteLength
    if (bytes > 96 * 1024 ** 2)
      throw Error('Field preview cache full. Reload to discard unused previews.')
    meshes.set(a.id, preview)
  }
  function persist(f: Field) {
    void db
      .then((lib) => lib.add([], { key, text: JSON.stringify(f) }))
      .catch((e) => fail('Autosave failed · ' + e))
  }
  function apply(f: Field, selection = ids, record = true) {
    checkBudget(f, meshes)
    if (record) history.set(f)
    set(f)
    select(selection)
    mode('move')
    persist(f)
  }
  async function restore(lib: Library, signal: AbortSignal, f: Field) {
    validate(f)
    const rows = await reload(lib),
      lookup = new Map(rows.map((a) => [a.id, a]))
    for (const id of new Set(f.items.map((i) => i.asset))) {
      const a = lookup.get(id)
      if (!a) throw Error('The field needs a missing library item. Open the portable .field file.')
      await prepare(lib, a, signal)
    }
    signal.throwIfAborted()
    apply(f, [])
    show({ mode: 'iso' })
  }
  useEffect(() => {
    void task(async (lib, s) => {
      const res = await fetch('/field-shelf.json', { signal: s }).catch(() => null)
      s.throwIfAborted()
      if (res?.ok && res.headers.get('content-type')?.includes('json')) mount(await res.json())
      else browse('My parts')
      remember(await references(await refs))
      const text = await lib.scene(key)
      if (!text && res?.ok && location.search === '?example') {
        const r = await fetch('/field-example.field', { signal: s })
        if (r.ok && r.headers.get('content-type') === 'application/octet-stream') {
          title('Trench network')
          return openPackage(lib, s, await r.blob(), true)
        }
      }
      if (text) await restore(lib, s, JSON.parse(text))
      else await reload(lib)
      if (location.hash === '#parts') browse('My parts')
      return 'Ready · Drop STL files or drag from the shelf.'
    })
  }, [])
  function move(sel: string[], dx: number, dy: number) {
    apply(
      {
        ...field,
        items: field.items.map((i) =>
          sel.includes(i.id) ? { ...i, x: i.x + dx, y: i.y + dy } : i,
        ),
      },
      sel,
    )
  }
  function edit(changes: Item[]) {
    const updated = new Map(changes.map((n) => [n.id, n]))
    apply({ ...field, items: field.items.map((i) => updated.get(i.id) ?? i) })
  }
  function place(added: Item[]) {
    apply(
      { ...field, items: [...field.items, ...added] },
      added.map((i) => i.id),
    )
  }
  function arrange(x: number, y: number, a: Asset) {
    const { mm } = a.report
    pitchX(+mm[0].toFixed(3))
    pitchY(+mm[1].toFixed(3))
    return {
      asset: a.id,
      id: crypto.randomUUID(),
      x: snap(x, field.grid),
      y: snap(y, field.grid),
      z: 0,
      angle: 0,
      scale: 1,
    }
  }
  function travel(back: boolean) {
    if (back) history.undo()
    else history.redo()
    apply(history.current, [], false)
  }
  function remove() {
    apply({ ...field, items: field.items.filter((n) => !ids.includes(n.id)) }, [])
  }
  function duplicate() {
    const d = field.grid || 10
    place(selected.map((n) => ({ ...n, id: crypto.randomUUID(), x: n.x + d, y: n.y - d })))
  }
  useEffect(() => {
    function press(e: KeyboardEvent) {
      if (busy || detail || /INPUT|SELECT|TEXTAREA/.test((e.target as HTMLElement).tagName)) return
      const k = e.key.toLowerCase(),
        mod = e.ctrlKey || e.metaKey,
        step = e.shiftKey ? 1 : field.grid || 1
      const action: Record<string, () => void> = mod
        ? {
            z: () => travel(!e.shiftKey),
            y: () => travel(false),
            a: () => select(field.items.map((n) => n.id)),
          }
        : {
            escape: () => {
              mode('move')
              select([])
            },
          }
      if (first)
        Object.assign(
          action,
          mod
            ? { d: duplicate }
            : {
                delete: remove,
                backspace: remove,
                r: () => edit(rotate(selected, 90)),
                f: () => show({ mode: 'focus' }),
                arrowleft: () => move(ids, -step, 0),
                arrowright: () => move(ids, step, 0),
                arrowup: () => move(ids, 0, step),
                arrowdown: () => move(ids, 0, -step),
              },
        )
      if (Object.hasOwn(action, k)) {
        e.preventDefault()
        attempt(action[k])
      }
    }
    window.addEventListener('keydown', press)
    return () => window.removeEventListener('keydown', press)
  })
  async function denseOpen(
    blob: Blob,
    name: string,
    signal: AbortSignal,
    card?: Card,
    existing?: Reference,
  ) {
    const d = await job<DenseView>({ kind: 'scan', blob, name }, signal, (n) =>
      say('Scanning ' + name + ' · ' + n + '%'),
    )
    if ((card || existing) && d.meta.hash !== (card || existing)!.hash)
      throw Error('Source checksum mismatch.')
    if (!existing) {
      say('Saving original bytes…')
      await retain(await refs, d.meta, blob, signal)
      remember(await references(await refs))
    }
    inspect({ ...d, card })
    return 'Reference only · original retained. No topology or print qualification.'
  }
  async function fromCard(c: Card, s: AbortSignal) {
    if (!/^[a-f0-9]{64}$/.test(c.hash)) throw Error('Bad shelf ID.')
    const res = await fetch('/field-source/' + c.hash + '.stl', { signal: s })
    if (!res.ok) throw Error('Missing file on local shelf.')
    const blob = await res.blob()
    if (blob.size !== c.size) throw Error('Local file size changed.')
    return blob
  }
  function choose(key: string, x = 0, y = 0) {
    void task(async (lib, s) => {
      const card = shelf.find((c) => c.hash === key)
      if (card?.allowed === false) throw Error('Preview only. Use Workspaces → Scenic Studio to inspect this original. Verify its licence before editing.')
      if (card?.dense) {
        const stored = dense.find((d) => d.hash === key)
        return denseOpen(
          stored ? await original(await refs, stored) : await fromCard(card, s),
          card.file,
          s,
          card,
          stored,
        )
      }
      let a = await lib.lookup(card ? 'sha256-' + card.hash : key)
      if (!a && card) {
        const blob = await fromCard(card, s)
        if ((await digest(await blob.arrayBuffer())) !== card.hash)
          throw Error('Local source checksum mismatch.')
        const result = await batch(
          lib,
          [new File([blob], card.file)],
          {
            category: card.category,
            title: card.title,
            creator: card.creator,
            sourceUrl: card.sourceUrl,
            tags: card.tags,
            collections: ['Local shelf'],
            listingId: card.terms,
          },
          s,
          say,
        )
        if (result.errors.length) throw Error(result.errors[0])
        a = result.results[0]
        await reload(lib)
      }
      if (!a) throw Error('Missing part.')
      await prepare(lib, a, s)
      if (tool === 'swap' && selected.length) {
        edit(selected.map((n) => ({ ...n, asset: a!.id })))
        return 'Replaced ' + selected.length + ' placements. Undo to restore.'
      }
      place([arrange(x, y, a)])
      return 'Placed ' + a.title + ' · Drag to move. R rotates. Shift-click selects more.'
    })
  }
  async function openPackage(lib: Library, signal: AbortSignal, file: Blob, isField: boolean) {
    const { field: f, archive } = isField ? await envelope(file) : { field: null, archive: file }
    const { entries } = await run<{ entries: Entry[] }>(
      { action: 'restore', file: archive },
      signal,
      say,
    )
    if (f && !f.items.every((i) => entries.some((e) => e.asset.id === i.asset)))
      throw Error('Field package is missing assets.')
    signal.throwIfAborted()
    await lib.add(entries)
    await reload(lib)
    if (f) await restore(lib, signal, f)
    else browse('My parts')
    return (
      'Opened ' +
      entries.length +
      ' unique meshes' +
      (f ? ' with ' + f.items.length + ' placements.' : '. Layout unchanged.')
    )
  }
  function imports(files: File[], x = 0, y = 0) {
    if (!files.length) return
    void task(async (lib, s) => {
      if (files.length === 1 && /\.(iron|field)$/i.test(files[0].name))
        return openPackage(lib, s, files[0], /\.field$/i.test(files[0].name))
      const ok: File[] = [],
        skipped: string[] = []
      for (const file of files) {
        s.throwIfAborted()
        const n =
          file.size >= 84
            ? new DataView(await file.slice(80, 84).arrayBuffer()).getUint32(0, true)
            : 0
        if (
          /\.stl$/i.test(file.name) &&
          (file.size > MAX_BYTES || (n > MAX_FACES && 84 + n * 50 === file.size))
        )
          skipped.push(file.name + ' · choose Open dense STL for a binary reference')
        else ok.push(file)
      }
      const { results, errors, duplicates } = await batch(lib, ok, {}, s, say)
      await reload(lib)
      const added: Item[] = []
      for (const a of results) {
        await prepare(lib, a, s)
        added.push(arrange(x, y, a))
        x +=
          a.report.mm[0] / 2 +
          (results[added.length]?.report.mm[0] ?? 0) / 2 +
          Math.max(5, field.grid)
      }
      if (added.length) {
        place(added)
        browse('My parts')
      }
      const issues = skipped.concat(errors)
      warn(!!issues.length)
      return (
        added.length +
        ' placed · ' +
        duplicates +
        ' reused' +
        (issues.length ? ' · ' + issues.length + ' skipped · ' + issues.join(' / ') : '')
      )
    })
  }
  function bridge(single: boolean) {
    void task(async (lib) => {
      const id = crypto.randomUUID()
      if (!single)
        await lib.add([], {
          key: 'section-' + id,
          text: JSON.stringify(toWorkshop(selected, byId)),
        })
      location.href = workshop + (single ? '#part=' + first.asset : '#section=' + id)
      return 'Opening workshop…'
    })
  }
  const options = [...new Set(shelf.map((a) => a.category))]
  const cards =
    tab === 'Shelf'
      ? shelf.map((c) => ({
          key: c.hash,
          name: c.title,
          label: c.category,
          mm: c.mm,
          thumb: c.thumb,
          terms: [c.title, c.creator, ...c.tags, c.category].join(' '),
          dense: c.dense,
        }))
      : assets
          .slice()
          .reverse()
          .map((a) => ({
            key: a.id,
            name: a.title,
            label: a.category,
            mm: a.report.mm,
            thumb: false,
            terms: [a.title, a.creator, a.category, ...a.tags].join(' '),
            dense: false,
          }))
  const words = query.toLowerCase().trim().split(/\s+/)
  const visible = cards.filter(
    (c) =>
      (tab !== 'Shelf' || category === 'All sets' || c.label === category) &&
      words.every((w) => c.terms.toLowerCase().includes(w)),
  )
  const quantities = new Map<string, number>()
  for (const n of field.items) quantities.set(n.asset, (quantities.get(n.asset) ?? 0) + 1)
  const picked = asset && shelf.find((c) => c.hash === asset.hash)
  const input = (
    label: string,
    accept: string,
    handler: (files: File[]) => void,
    multiple = false,
  ) => (
    <label className="button">
      <FolderOpen />
      {label}
      <input
        aria-label={label}
        hidden
        type="file"
        accept={accept}
        multiple={multiple}
        disabled={busy}
        onChange={(e) => {
          const files = Array.from(e.target.files!)
          e.target.value = ''
          if (files.length) handler(files)
        }}
      />
    </label>
  )
  return (
    <>
      <header>
        <Anvil />
        <strong>TRENCHWORKS</strong>
        <span className="section">Field Studio</span>
        <input aria-label="Field name" value={name} onChange={(e) => title(e.target.value)} />
        <button title="Undo (Ctrl Z)" disabled={busy} onClick={() => travel(true)}>
          <Undo2 />
        </button>
        <button title="Redo" disabled={busy} onClick={() => travel(false)}>
          <Redo2 />
        </button>
        <div className="fill" />
        <button
          disabled={busy}
          onClick={() =>
            void task(async (lib) => {
              if (!name.trim() || name === 'autosave') throw Error('Choose a field name.')
              await lib.add([], { key: manual + name, text: JSON.stringify(field) })
              return 'Saved ' + name + ' in this browser.'
            })
          }
        >
          Save
        </button>
        <button
          disabled={busy}
          onClick={() =>
            void task(async (lib, s) => {
              const text = await lib.scene(manual + name)
              if (!text) throw Error('Use the saved name to reopen a field.')
              await restore(lib, s, JSON.parse(text))
              return 'Reopened ' + name
            })
          }
        >
          Reopen
        </button>
        {input('Open', '.iron,.field', imports)}
        <button
          className="gold"
          disabled={!field.items.length || busy}
          onClick={() =>
            void task(async (lib) => {
              save(name + '.field', await bundle(lib, field, assets))
              return 'Portable field saved with the meshes used. Dense originals are separate.'
            })
          }
        >
          <Download />
          Save .field
        </button>
        <button onClick={() => window.open("../../src/field/linked/index.html", "_blank", "noopener")}>Linked originals ↗</button>
        <Workspaces active="field" />
      </header>
      <main inert={busy || !!detail}>
        <aside>
          <h2>
            Parts <span>{tab === 'Dense' ? dense.length : visible.length}</span>
          </h2>
          <div className="buttons">
            {input('Import STL / GLB', '.stl,.glb', imports, true)}
            {input('Open dense STL', '.stl', ([f]) => void task((_, s) => denseOpen(f, f.name, s)))}
          </div>
          <div className="tabs">
            {['Shelf', 'My parts', 'Dense'].map((t) => (
              <button
                key={t}
                className={tab === t ? 'on' : ''}
                onClick={() => {
                  browse(t)
                  search('')
                  more(48)
                }}
              >
                {t}
              </button>
            ))}
          </div>
          {tab !== 'Dense' && (
            <div className="search">
              <Search />
              <input
                placeholder="Search kits and creators"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
            </div>
          )}
          {tab === 'Shelf' && (
            <select
              aria-label="Collection"
              value={category}
              onChange={(e) => filter(e.target.value)}
            >
              {['All sets', ...options].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          )}
          <div className="cards">
            {tab === 'Dense'
              ? dense.map((r) => (
                  <button
                    key={r.hash}
                    className="wide"
                    disabled={busy}
                    onClick={() =>
                      void task(async (_, s) =>
                        denseOpen(
                          await original(await refs, r),
                          r.name,
                          s,
                          shelf.find((c) => c.hash === r.hash),
                          r,
                        ),
                      )
                    }
                  >
                    <Layers />
                    {r.name}
                    <small>{r.facets.toLocaleString()} faces · reference</small>
                  </button>
                ))
              : visible.slice(0, limit).map((c) => (
                  <button
                    key={c.key}
                    title={c.name}
                    className={'card ' + (c.thumb ? '' : 'wide')}
                    disabled={busy}
                    draggable
                    onDragStart={(e) => e.dataTransfer.setData('application/x-foundry', c.key)}
                    onClick={() => choose(c.key)}
                  >
                    {c.thumb ? (
                      <img
                        alt=""
                        loading="lazy"
                        draggable={false}
                        src={'/field-thumb/' + c.key + '.png'}
                      />
                    ) : (
                      <Box />
                    )}
                    <b>{c.name}</b>
                    <small>{c.dense ? 'Dense · inspect' : fmt(c.mm.map(Math.round)) + ' mm'}</small>
                  </button>
                ))}
            {tab !== 'Dense' && visible.length > limit && (
              <button className="wide" onClick={() => more(limit + 48)}>
                More results
              </button>
            )}
            {(tab === 'Dense' ? !dense.length : !visible.length) && (
              <p className="wide">
                {tab === 'Dense'
                  ? 'Open a binary STL, up to 5 million faces.'
                  : tab === 'Shelf' && !shelf.length
                    ? 'No local shelf mounted. Drop files onto the field.'
                    : 'Drop STL files or try another search.'}
              </p>
            )}
          </div>
        </aside>
        <section className={tool}>
          <Stage
            field={field}
            selection={ids}
            previews={meshes}
            busy={busy || !!detail}
            view={view}
            onMove={move}
            onSelect={(sel) => {
              select(sel)
              mode('move')
            }}
            drawing={tool === 'draw' && !!first}
            onLine={(a, b) =>
              attempt(() => {
                const added = line(first, a, b, spacing, offset)
                place(added)
                say(
                  'Added ' + added.length + ' copies at ' + spacing + ' mm spacing. Original kept.',
                )
              })
            }
            onDrop={(d, x, y) => {
              const k = d.getData('application/x-foundry')
              if (k) choose(k, x, y)
              else imports(Array.from(d.files), x, y)
            }}
          />
          <nav>
            {(['iso', 'top', 'focus'] as const).map((mode, i) => (
              <button
                key={mode}
                disabled={mode === 'focus' && !first}
                onClick={() => show({ mode })}
              >
                {i === 2 && <Focus />}
                {['Fit field', 'Top', 'Frame selection'][i]}
              </button>
            ))}
          </nav>
          {!field.items.length && (
            <div className="empty">
              <Upload />
              <h1>Drop your terrain here</h1>Drag in STL files or choose parts from the library.
            </div>
          )}
          {tool !== 'move' && (
            <div className="hint">
              {tool === 'draw'
                ? 'Drag from first centre to last · Esc cancels'
                : 'Choose a replacement from the library · Esc cancels'}
            </div>
          )}
          <div className="legend">
            {field.width} × {field.height} mm &nbsp; / &nbsp; {field.items.length} placed &nbsp; /
            &nbsp; {new Set(field.items.map((n) => n.asset)).size} meshes
          </div>
        </section>
        <aside className="right">
          <h2>Battlefield</h2>
          <div className="three">
            {(['width', 'height', 'grid'] as const).map((k) => (
              <NumberBox
                key={k}
                title={k}
                value={field[k]}
                change={(v) => attempt(() => apply({ ...field, [k]: v }))}
              />
            ))}
          </div>
          <small>Millimetres · grid 0 disables snapping</small>
          <div className="buttons">
            <button onClick={() => select(field.items.map((n) => n.id))}>Select all</button>
            <button
              onClick={() => {
                apply(empty(), [])
                show({ mode: 'iso' })
              }}
            >
              Clear field
            </button>
          </div>
          {first && asset ? (
            <>
              <h2>{selected.length === 1 ? 'Placement' : selected.length + ' selected'}</h2>
              <b>{asset.title}</b>
              <small>{fmt(asset.report.mm)} mm · native</small>
              <div className="buttons">
                <button title="Duplicate" onClick={() => attempt(duplicate)}>
                  <Copy />
                  Copy
                </button>
                <button title="Rotate 90°" onClick={() => edit(rotate(selected, 90))}>
                  <RotateCw />
                  90°
                </button>
                <button title="Remove" onClick={remove}>
                  <Trash2 />
                </button>
              </div>
              <div className="three">
                {(['x', 'y', 'z'] as const).map((k) => (
                  <NumberBox
                    key={k}
                    title={k}
                    value={first[k]}
                    change={(v) =>
                      attempt(() => edit(selected.map((n) => ({ ...n, [k]: n[k] + v - first[k] }))))
                    }
                  />
                ))}
              </div>
              <div className="two">
                <NumberBox
                  title="Yaw °"
                  value={first.angle}
                  change={(v) => attempt(() => edit(rotate(selected, v - first.angle)))}
                />
                <NumberBox
                  title="Scale"
                  step={0.05}
                  value={first.scale}
                  change={(v) =>
                    attempt(() =>
                      edit(selected.map((n) => ({ ...n, scale: (n.scale * v) / first.scale }))),
                    )
                  }
                />
              </div>
              <div className="buttons">
                <button
                  className={tool === 'swap' ? 'gold' : ''}
                  onClick={() => mode(tool === 'swap' ? 'move' : 'swap')}
                >
                  {tool === 'swap' ? 'Cancel swap' : 'Swap part'}
                </button>
                <button
                  disabled={selected.length !== 1}
                  className={tool === 'draw' ? 'gold' : ''}
                  onClick={() => {
                    const [w, h] = asset.report.mm
                    space(+(Math.max(w, h) * first.scale).toFixed(4))
                    turn(w >= h ? 0 : -90)
                    mode(tool === 'draw' ? 'move' : 'draw')
                  }}
                >
                  {tool === 'draw' ? 'Cancel run' : 'Draw a run'}
                </button>
              </div>
              {tool === 'draw' && (
                <>
                  <div className="two">
                    <NumberBox title="Pitch mm" value={spacing} change={space} />
                    <NumberBox title="Yaw offset °" value={offset} step={90} change={turn} />
                  </div>
                  <small>
                    Choose a kit pitch. Drag to create copies between centres. The source stays in
                    place.
                  </small>
                </>
              )}
              <h2>Repeat selection</h2>
              <div className="two">
                <NumberBox title="Columns" value={cols} change={across} />
                <NumberBox title="Rows" value={rows} change={along} />
                <NumberBox title="X pitch" value={gapX} change={pitchX} />
                <NumberBox title="Y pitch" value={gapY} change={pitchY} />
              </div>
              <button
                className="gold"
                onClick={() =>
                  attempt(() => {
                    const items = repeat(selected, cols, rows, gapX, gapY)
                    if (items.length) place(items)
                  })
                }
              >
                <Plus />
                Build array
              </button>
              <small>Counts include the selection. Overlaps are allowed.</small>
              <button disabled={busy || selected.length !== 1} onClick={() => bridge(true)}>
                <Scissors />
                Cut or extract part
              </button>
              <button disabled={busy} onClick={() => bridge(false)}>
                Open selection in workshop
                <ChevronRight />
              </button>
              <small>
                {asset.creator} {picked?.terms}{' '}
                {asset.report.solid ? '' : 'Topology warnings. Inspect before export.'}
              </small>
            </>
          ) : (
            <>
              <h2>Assemble a field</h2>
              <p>
                Drag parts onto the board. Shift-click to select a group. Repeat the group in rows
                or columns.
              </p>
              <p>
                Drag empty space to orbit, right-drag to pan and scroll to zoom. Alt-drag a piece to
                bypass snapping.
              </p>
              <p>R rotates · Ctrl+D copies · F frames · Delete removes · arrows move</p>
              <p>
                Open a selection in the workshop for cuts, Boolean operations and print validation.
              </p>
              {shelf.length > 0 && (
                <button
                  disabled={busy}
                  onClick={() =>
                    void task(async (lib, s) => {
                      const r = await fetch('/field-example.field', { signal: s })
                      if (!r.ok) throw Error('No example mounted.')
                      return openPackage(lib, s, await r.blob(), true)
                    })
                  }
                >
                  Open local trench example
                </button>
              )}
            </>
          )}
          {!!field.items.length && (
            <>
              <h2>Parts list</h2>
              <small>Select every copy of a mesh to move or swap them together.</small>
              {Array.from(quantities, ([id, count]) => (
                <button
                  key={id}
                  className="quantity"
                  onClick={() => {
                    mode('move')
                    select(field.items.filter((n) => n.asset === id).map((n) => n.id))
                  }}
                >
                  <b>{count}</b>
                  <span>{byId.get(id)?.title}</span>
                </button>
              ))}
            </>
          )}
        </aside>
      </main>
      <footer>
        <span role="status" className={error ? 'error' : ''}>
          {status}
        </span>
        {busy && <button onClick={() => ctrl.current?.abort()}>Cancel</button>}
        <div className="fill" />
        <small>Layout previews · unqualified</small>
      </footer>
      {detail && (
        <div className="back">
          <article role="dialog" aria-label="Dense reference">
            <Viewport meshes={[detail.preview]} reset={0} />
            <aside>
              <button onClick={() => inspect(undefined)}>
                <X />
                Close
              </button>
              <h2>Dense reference</h2>
              <b>{detail.meta.name}</b>
              <p>
                {detail.meta.facets.toLocaleString()} facets · {detail.meta.size.toLocaleString()}{' '}
                bytes
              </p>
              <b>{fmt(detail.meta.high.map((v, i) => v - detail.meta.low[i]))} mm</b>
              <small>
                Min {fmt(detail.meta.low)}
                <br />
                Max {fmt(detail.meta.high)}
              </small>
              <p>{detail.meta.degenerate} degenerate faces · topology unchecked</p>
              <small>
                SHA-256
                <br />
                {detail.meta.hash}
              </small>
              <p>
                Reduced preview · {detail.preview.indices.length / 3} faces. Small details and
                entire shells may be missing. Working copies inherit these losses.
              </p>
              <button
                disabled={busy}
                onClick={() =>
                  void task(async () => {
                    save(detail.meta.name, await original(await refs, detail.meta))
                    return 'Original downloaded.'
                  })
                }
              >
                Download original
              </button>
              <button disabled={busy}
                onClick={() => window.open('./linked/index.html#source=' + detail.meta.hash, '_blank', 'noopener')}>
                Place original in Field Studio ↗
              </button>
              <button
                disabled={busy || !detail.preview.indices.length}
                className="gold"
                onClick={() =>
                  void task(async (lib, s) => {
                    const entry = await job<Entry>(
                      {
                        kind: 'copy',
                        mesh: detail.preview,
                        hash: detail.meta.hash,
                        name: detail.meta.name,
                        info: {
                          creator: detail.card?.creator,
                          sourceUrl: detail.card?.sourceUrl,
                          category: detail.card?.category ?? 'Reduced',
                          tags: ['reduced', 'unqualified'],
                        },
                      },
                      s,
                    )
                    await lib.add([entry])
                    await reload(lib)
                    browse('My parts')
                    search('')
                    inspect(undefined)
                    return 'Reduced working copy saved in My parts · inspect before editing.'
                  })
                }
              >
                Save reduced working copy
              </button>
              <small>Reference originals stay separate from .field and .iron packages.</small>
              {busy && <button onClick={() => ctrl.current?.abort()}>Cancel</button>}
              {(busy || error) && <p>{status}</p>}
            </aside>
          </article>
        </div>
      )}
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
