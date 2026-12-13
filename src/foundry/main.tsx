import { Workspaces } from '../Workspaces'
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Anvil,
  Box,
  Boxes,
  ChevronRight,
  Download,
  Focus,
  FolderOpen,
  Layers,
  Plus,
  Redo2,
  Save,
  Search as Magnifier,
  Star,
  Undo2,
  Upload,
} from 'lucide-react'
import { batch, run } from './client'
import {
  openLibrary,
  pack,
  Search,
  type Asset,
  type Entry,
  type Library,
  type Classification,
} from './library'
import { blank, History, parseScene, snap, type Scene, type Output } from './scene'
import { DenseSTL } from './DenseSTL'
import { Viewport } from './Viewport'
import { MAX_FACES, MAX_BYTES, type Mesh, type V } from './mesh'
import type { Op } from './operations'
import demo from '../../examples/iron-foundry/relay.iron?url'
import './styles.css'

type Workspace = { scene: Scene; asset?: string; view: 'scene' | 'asset' }
const library = openLibrary()
const initial: Workspace = { scene: blank(), view: 'scene' }
function download(name: string, data: Blob | ArrayBuffer) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(data instanceof Blob ? data : new Blob([data]))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 60000)
}
function Vector({ id, value = [0, 0, 0] }: { id: string; value?: V }) {
  return (
    <div className="vector">
      <small>{id}</small>
      {value.map((n, i) => (
        <input
          aria-label={id + ' ' + 'XYZ'[i]}
          name={id + i}
          type="number"
          step="any"
          defaultValue={n}
          key={i}
          required
        />
      ))}
    </div>
  )
}
function read(f: FormData, id: string) {
  return [0, 1, 2].map((i) => Number(f.get(id + i))) as V
}
function dimensions(a: Asset) {
  return a.report.mm.map((n) => +n.toFixed(2)).join(' × ')
}
function App() {
  const history = useRef(new History(initial)).current
  const [state, set] = useState(initial),
    [rows, catalog] = useState<Asset[]>([]),
    [meshes, paint] = useState<Mesh[]>([])
  const [query, search] = useState(''),
    [favorites, filter] = useState(false),
    [reset, focus] = useState(0),
    [limit, more] = useState(60)
  const [status, say] = useState('Opening library…'),
    [busy, lock] = useState(true),
    [failure, error] = useState(false)
  const [mode, choose] = useState<Classification | 'project'>('strict'),
    [op, selectOp] = useState<Op['kind']>('pose')
  const [selection, select] = useState(''),
    [project, title] = useState('Workshop')
  const [denseFile, openDense] = useState<File>()
  const controller = useRef<AbortController | null>(null)
  const { scene, view } = state,
    asset = rows.find((a) => a.id === state.asset),
    r = asset?.report
  useEffect(() => {
    if ((view === 'asset' || scene.mode === 'free') && (mode === 'hybrid' || mode === 'project'))
      choose('strict')
  }, [view, scene.mode, mode])
  const node = scene.nodes.find((n) => n.key === selection)
  const index = useMemo(() => new Search(rows), [rows])
  const matches = index.find(query)
  const visible = rows.filter((a) => matches.has(a.id) && (!favorites || a.favorite))
  async function task(job: (db: Library, signal: AbortSignal) => Promise<string>) {
    if (controller.current) return
    const abort = new AbortController()
    controller.current = abort
    error(false)
    lock(true)
    say('Working…')
    try {
      say(await job(await library, abort.signal))
    } catch (e) {
      error(true)
      say(String(e))
      catalog(await library.then((db) => db.list()).catch(() => []))
    } finally {
      lock(false)
      controller.current = null
    }
  }
  async function show(next: Workspace, signal: AbortSignal, record = true) {
    const meshes = await run<Mesh[]>({ action: 'scene', scene: next.scene }, signal, say)
    if (record) history.set(next)
    set(next)
    paint(meshes)
  }
  async function display(next: Workspace, signal: AbortSignal, record = true) {
    if (next.view === 'scene') return show(next, signal, record)
    const mesh = await run<Mesh>({ action: 'preview', asset: next.asset! }, signal, say)
    if (record) history.set(next)
    set(next)
    paint([mesh])
  }
  async function restore(db: Library, signal: AbortSignal, file: Blob) {
    const result = await run<{ entries: Entry[]; scene?: string }>(
      { action: 'restore', file },
      signal,
      say,
    )
    const next = result.scene ? parseScene(result.scene) : scene
    await db.add(result.entries)
    catalog(await db.list())
    await show(
      { scene: next, view: 'scene', asset: next.nodes[0]?.asset ?? result.entries[0]?.asset.id },
      signal,
    )
    select('')
    return 'Opened ' + result.entries.length + ' library items. Save the scene to keep this layout.'
  }
  useEffect(() => {
    void task(async (db, signal) => {
      const rows = await db.list(),
        saved = await db.scene('Workshop')
      catalog(rows)
      const part = location.hash.match(/^#part=((?:edit|sha256)-[0-9a-f]{64})$/)?.[1]
      const section = location.hash.match(/^#section=([0-9a-f-]{36})$/)?.[1]
      if (part && rows.some(a => a.id === part)) {
        await display({scene: {...blank(), mode:'free'},view:'asset',asset:part},signal)
        return 'Edit a working copy, then return to Field studio → My parts.'
      }
      if (section) {
        const text = await db.scene('section-' + section)
        if (!text) throw Error('Missing field selection.')
        const scene = parseScene(text)
        title('Section ' + section.slice(0,8))
        await show({scene,view:'scene',asset:scene.nodes[0]?.asset},signal)
        return 'Field selection · edits here are independent of the board.'
      }
      if (!rows.length && !saved) {
        const msg = await restore(db, signal, await (await fetch(demo)).blob())
        await db.add([], { key: 'Workshop', text: JSON.stringify(history.current.scene) })
        return 'Relay Works · Example loaded into your local workshop.'
      }
      const scene = saved ? parseScene(saved) : blank()
      await show({ scene, view: 'scene', asset: scene.nodes[0]?.asset ?? rows[0]?.id }, signal)
      return 'Local workshop ready.'
    })
  }, [])
  function change(next: Scene) {
    void task(async (_, signal) => {
      await show({ ...state, scene: next, view: 'scene' }, signal)
      return 'Scene updated. Save to keep changes.'
    })
  }
  function travel(back: boolean) {
    void task(async (_, signal) => {
      if (back) history.undo()
      else history.redo()
      try {
        await display(history.current, signal, false)
      } catch (e) {
        if (back) history.redo()
        else history.undo()
        throw e
      }
      select('')
      return back ? 'Undo' : 'Redo'
    })
  }
  function openAsset(a: Asset) {
    void task(async (_, signal) => {
      await display({ ...state, view: 'asset', asset: a.id }, signal)
      return a.report.warnings.join(' ') || 'No topology flags. Physical print untested.'
    })
  }
  function importFiles(files: File[]) {
    void task(async (db, signal) => {
      // Only reroute a single oversized binary STL. Do not take normal
      // ASCII imports, GLBs or mixed batch/directory imports out of the library.
      const file = files[0]
      if (files.length === 1 && /[.]stl$/i.test(file.name) && file.size > 84 + 50 * MAX_FACES) {
        const header = new DataView(await file.slice(0, 84).arrayBuffer())
        signal.throwIfAborted()
        if (file.size > MAX_BYTES || 84 + header.getUint32(80, true) * 50 === file.size) {
          openDense(file)
          return 'Opened separately in Dense STL. The library and scene are unchanged.'
        }
      }
      const { errors, results, duplicates } = await batch(db, files, {}, signal, say)
      catalog(await db.list())
      filter(false)
      search('')
      if (results.length) await display({ ...state, asset: results[0].id, view: 'asset' }, signal)
      error(!!errors.length)
      return (
        results.length -
        duplicates +
        ' added · ' +
        duplicates +
        ' duplicates · ' +
        errors.length +
        ' rejected. ' +
        errors.join(' / ')
      )
    })
  }
  function edit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const make = (): Op => {
      switch (op) {
        case 'pose':
          return {
            kind: op,
            pose: {
              move: read(f, 'Move'),
              degrees: read(f, 'Rotate'),
              scale: read(f, 'Scale'),
              pivot: read(f, 'Pivot'),
              normal: read(f, 'Up'),
            },
          }
        case 'cut':
          return {
            kind: op,
            normal: read(f, 'Normal'),
            offset: Number(f.get('offset')),
            keep: f.get('keep') as 'positive' | 'negative',
          }
        case 'bed':
          return { kind: op, face: String(f.get('face')) }
        case 'shell':
          return { kind: op, index: Number(f.get('index')) - 1 }
        case 'recess':
        case 'crop':
          return { kind: op, low: read(f, 'Lower'), high: read(f, 'Upper') }
        default:
          return { kind: op }
      }
    }
    void task(async (db, signal) => {
      const {
        asset: copy,
        blob,
        mesh,
      } = await run<Entry & { mesh: Mesh }>(
        {
          action: 'edit',
          asset: asset!.id,
          op: make(),
          tool: (f.get('tool') as string) || undefined,
          title: String(f.get('title')),
        },
        signal,
        say,
      )
      await db.add([{ asset: copy, blob }])
      catalog(await db.list())
      const next = { ...state, asset: copy.id }
      history.set(next)
      set(next)
      paint([mesh])
      search('')
      filter(false)
      return (
        'Saved working copy · ' +
        dimensions(copy) +
        ' mm · ' +
        copy.report.triangles +
        ' faces. Source preserved.'
      )
    })
  }
  function place(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const move = read(f, 'Position').map((x) => snap(x, +f.get('grid')!)) as V
    if (scene.mode !== 'free') move[2] = 0
    const key = node?.key ?? 'Part ' + (scene.nodes.length + 1) + '-' + crypto.randomUUID().slice(0, 4)
    const instance = {
      key,
      asset: node?.asset ?? asset!.id,
      pose: { move, degrees: read(f, 'Angles'), scale: read(f, 'Factors') },
      zone: f.get('zone') as 'BERM_TOP' | 'TRENCH_FLOOR',
    }
    change({
      ...scene,
      nodes: node ? scene.nodes.map((n) => (n === node ? instance : n)) : [...scene.nodes, instance],
    })
    select('')
  }
  function output(only = false) {
    void task(async (_, signal) => {
      const target: Scene = only
        ? { ...blank(), mode: 'free', nodes: [{ key: 'piece', asset: asset!.id, pose: {} }] }
        : scene
      const result = await run<Output>({ action: 'scene', scene: target, export: mode }, signal, say)
      download(result.name, result.bytes)
      return result.notes.join(' / ') || 'Guided editor project exported.'
    })
  }
  return (
    <>
      <header>
        <Anvil />
        <strong>IRON FOUNDRY</strong>
        <span className="brand">Trenchworks</span>
        <div className="fill" />
        <button disabled={busy} onClick={() => travel(true)} title="Undo">
          <Undo2 />
        </button>
        <button disabled={busy} onClick={() => travel(false)} title="Redo">
          <Redo2 />
        </button>
        <input aria-label="Scene name" value={project} onChange={(e) => title(e.target.value)} />
        <button
          disabled={busy || !project.trim()}
          onClick={() =>
            task(async (db) => {
              if (project.startsWith('iron-field/') || /^section-[0-9a-f-]{36}$/.test(project))
                throw Error('This name is reserved for Field Studio. Choose another scene name.')
              await db.add([], { key: project, text: JSON.stringify(scene) })
              return 'Saved ' + project + ' locally.'
            })
          }
        >
          <Save />
          Save scene
        </button>
        <button
          disabled={busy}
          onClick={() =>
            task(async (db, signal) => {
              const text = await db.scene(project)
              if (!text) throw Error('No saved scene with this name.')
              await show({ ...state, scene: parseScene(text), view: 'scene' }, signal)
              select('')
              return 'Reopened ' + project
            })
          }
        >
          <FolderOpen />
          Reopen
        </button>
        <button onClick={() => window.open("../../src/field/linked/index.html", "_blank", "noopener")}>Linked originals ↗</button>
        <Workspaces active="foundry" />
      </header>
      <fieldset disabled={busy}>
        <main>
          <aside>
            <h2>
              Asset library <em>{rows.length}</em>
            </h2>
            <div className="row">
              <label className="button primary">
                <Upload />
                Import meshes
                <input
                  hidden
                  type="file"
                  multiple
                  accept=".stl,.glb"
                  aria-label="Import meshes"
                  onChange={(e) => {
                    importFiles(Array.from(e.target.files!))
                    e.target.value = ''
                  }}
                />
              </label>
              <label className="button" title="Import a directory">
                <FolderOpen />
                <input
                  hidden
                  type="file"
                  multiple
                  {...{ webkitdirectory: '' }}
                  aria-label="Import directory"
                  onChange={(e) => {
                    importFiles(Array.from(e.target.files!))
                    e.target.value = ''
                  }}
                />
              </label>
            </div>
            <p>Library: 24 MiB · STL in mm · GLB in metres. Open larger STLs one at a time.</p>
            <DenseSTL download={download} source={denseFile} setSource={openDense} />
            <div className="row find">
              <Magnifier />
              <input
                aria-label="Search assets"
                placeholder="Search library"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
              <button
                className={favorites ? 'on' : ''}
                title="Favorites"
                onClick={() => filter(!favorites)}
              >
                <Star />
              </button>
            </div>
            <div className="list">
              {visible.slice(0, limit).map((a) => (
                <button
                  key={a.id}
                  className={a === asset ? 'entry active' : 'entry'}
                  onClick={() => openAsset(a)}
                >
                  {a.favorite ? <Star /> : a.parents.length ? <Layers /> : <Box />}
                  <span>
                    {a.title}
                    <small>
                      {a.category} · {a.report.triangles.toLocaleString()} faces
                    </small>
                  </span>
                  <ChevronRight />
                </button>
              ))}
              {visible.length > limit && <button onClick={() => more(limit + 60)}>Show more</button>}
            </div>
            <div className="storage">
              <button
                onClick={() =>
                  task(async (db, signal) => restore(db, signal, await (await fetch(demo)).blob()))
                }
              >
                Load Relay Works example
              </button>
              <label className="button">
                Open .iron
                <input
                  type="file"
                  hidden
                  aria-label="Open archive"
                  accept=".iron"
                  onChange={(e) => {
                    const file = e.target.files![0]
                    if (file) void task((db, s) => restore(db, s, file))
                    e.target.value = ''
                  }}
                />
              </label>
              <button
                onClick={() =>
                  task(async (db) => {
                    download(project + '.iron', await pack(db, rows, JSON.stringify(scene)))
                    return 'Saved entire library and active scene.'
                  })
                }
              >
                Back up all
              </button>
            </div>
          </aside>
          <section>
            <nav>
              <button className={view === 'scene' ? 'on' : ''} onClick={() => change(scene)}>
                <Boxes />
                Scene
              </button>
              <button
                disabled={!asset}
                className={view === 'asset' ? 'on' : ''}
                onClick={() => openAsset(asset!)}
              >
                <Box />
                Part
              </button>
              <div className="fill" />
              <button title="Reset camera" onClick={() => focus(reset + 1)}>
                <Focus />
              </button>
            </nav>
            <Viewport meshes={meshes} reset={reset} />
            <div className="caption">
              <b>
                {view === 'scene'
                  ? scene.mode + ' · ' + scene.nodes.length + ' placements'
                  : asset?.title}
              </b>
              <small>
                {meshes.reduce((sum, m) => sum + m.indices.length / 3, 0).toLocaleString()} triangles ·
                Orbit / pan / zoom
              </small>
            </div>
          </section>
          <aside className="right">
            {view === 'asset' && asset && r ? (
              <>
                <h2>
                  Mesh lab
                  <button
                    title="Toggle favorite"
                    onClick={() =>
                      task(async (db) => {
                        await db.update(asset, { favorite: !asset.favorite })
                        catalog(await db.list())
                        return 'Favorite updated.'
                      })
                    }
                  >
                    <Star fill={asset.favorite ? 'currentColor' : 'none'} />
                  </button>
                </h2>
                <b>{asset.title}</b>
                <p>
                  {dimensions(asset)} mm · Bed candidate {r.bedFace ?? 'unknown'}
                </p>
                <div className="metrics">
                  <span>{r.watertight ? 'Closed' : 'Check edges'}</span>
                  <span>{r.shells} shells</span>
                  <span className={r.steep ? 'warn' : ''}>{r.steep} steep</span>
                </div>
                <details>
                  <summary>Inspection report</summary>
                  <pre>{JSON.stringify(r, null, 2)}</pre>
                  <p>{asset.recipe}</p>
                </details>
                <details>
                  <summary>Catalog details</summary>
                  <form
                    key={asset.id}
                    onSubmit={(e) => {
                      e.preventDefault()
                      const f = new FormData(e.currentTarget)
                      const val = (id: string) => String(f.get(id))
                      const words = (id: string) =>
                        val(id)
                          .split(',')
                          .map((s) => s.trim())
                          .filter(Boolean)
                      void task(async (db) => {
                        await db.update(asset, {
                          title: val('title'),
                          category: val('category'),
                          sourceUrl: val('sourceUrl'),
                          tags: words('tags'),
                          collections: words('collections'),
                          classification: val('classification') as Classification,
                        })
                        catalog(await db.list())
                        return 'Catalog updated.'
                      })
                    }}
                  >
                    {(['title', 'category', 'sourceUrl', 'tags', 'collections'] as const).map((k) => (
                      <label key={k}>
                        {k}
                        <input name={k} defaultValue={asset[k]} required={k === 'title'} />
                      </label>
                    ))}
                    <label>
                      Intended workflow
                      <select name="classification" defaultValue={asset.classification}>
                        {['unqualified', 'strict', 'conventional', 'detail', 'hybrid', 'separate'].map(
                          (k) => (
                            <option key={k}>{k}</option>
                          ),
                        )}
                      </select>
                    </label>
                    <button>Save details</button>
                  </form>
                  <button
                    onClick={() =>
                      task(async (db) => {
                        download(asset.file, await db.file(asset))
                        return 'Downloaded unchanged bytes.'
                      })
                    }
                  >
                    Download source
                  </button>
                </details>
                <h3>Make a working copy</h3>
                <form key={asset.id + op} onSubmit={edit}>
                  <select
                    aria-label="Operation"
                    value={op}
                    onChange={(e) => selectOp(e.target.value as Op['kind'])}
                  >
                    {Object.entries({
                      pose: 'Transform / mirror',
                      bed: 'Set bed face',
                      shell: 'Extract shell',
                      cut: 'Plane cut / remove base',
                      crop: 'Crop to box',
                      recess: 'Cut a recess',
                      ground: 'Ground at Z = 0',
                      center: 'Center XY and ground',
                      union: 'Union',
                      subtract: 'Subtract',
                      intersect: 'Intersect',
                      flip: 'Reverse all faces',
                      cleanup: 'Remove duplicate / zero-area faces',
                    }).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                  {op === 'pose' && (
                    <>
                      <p>X / Y / Z · mm, degrees, scale factors</p>
                      <Vector id="Move" />
                      <Vector id="Rotate" />
                      <Vector id="Scale" value={[1, 1, 1]} />
                      <Vector id="Pivot" />
                      <Vector id="Up" value={[0, 0, 1]} />
                    </>
                  )}
                  {op === 'bed' && (
                    <label>
                      Bed face
                      <select name="face" defaultValue={r.bedFace ?? '-Z'}>
                        {['-Z', '+Z', '-X', '+X', '-Y', '+Y'].map((face) => (
                          <option key={face}>{face}</option>
                        ))}
                      </select>
                    </label>
                  )}
                  {op === 'shell' && (
                    <label>
                      Shell number
                      <input type="number" name="index" defaultValue="1" min="1" max={r.shells} />
                    </label>
                  )}
                  {op === 'cut' && (
                    <>
                      <Vector id="Normal" value={[0, 0, 1]} />
                      <label>
                        Offset mm
                        <input name="offset" type="number" step="any" defaultValue="0" />
                      </label>
                      <select name="keep">
                        <option value="positive">Keep positive side</option>
                        <option value="negative">Keep negative side</option>
                      </select>
                    </>
                  )}
                  {['crop', 'recess'].includes(op) && (
                    <>
                      <Vector id="Lower" value={r.low} />
                      <Vector id="Upper" value={r.high} />
                    </>
                  )}
                  {['subtract', 'union', 'intersect'].includes(op) && (
                    <label>
                      Tool in source coordinates
                      <select name="tool">
                        {rows
                          .filter((a) => a !== asset)
                          .map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.title}
                            </option>
                          ))}
                      </select>
                    </label>
                  )}
                  <input
                    aria-label="Copy name"
                    required
                    name="title"
                    defaultValue={asset.title.replace(/\.stl$/i, '') + ' · ' + op}
                  />
                  <button className="primary">
                    <Plus />
                    Save working copy
                  </button>
                </form>
                <button
                  onClick={() => {
                    select('')
                    change(scene)
                  }}
                >
                  Use in scene <ChevronRight />
                </button>
              </>
            ) : (
              <>
                <h2>
                  Composition <em>{scene.nodes.length}</em>
                </h2>
                <div className="row">
                  <select
                    aria-label="Chassis"
                    value={scene.mode}
                    onChange={(e) => change({ ...scene, mode: e.target.value as Scene['mode'] })}
                  >
                    <option>Straight</option>
                    <option>90° Corner</option>
                    <option value="free">Freeform</option>
                  </select>
                  <button
                    onClick={() => {
                      select('')
                      change({ ...scene, nodes: [] })
                    }}
                  >
                    Clear
                  </button>
                </div>
                <p>
                  {scene.mode === 'free'
                    ? 'World coordinates · Z up · overlap allowed'
                    : '120 × 120 mm · 58 mm opening · 8 sockets'}
                </p>
                <div className="instances">
                  {scene.nodes.map((n) => (
                    <button
                      key={n.key}
                      className={selection === n.key ? 'active' : ''}
                      onClick={() => select(selection === n.key ? '' : n.key)}
                    >
                      <Layers />
                      {rows.find((a) => a.id === n.asset)?.title ?? n.key}
                      <small>{n.pose.move?.slice(0, 2).join(', ')}</small>
                    </button>
                  ))}
                </div>
                {asset && (
                  <>
                    <h3>{node ? 'Edit placement' : 'Add ' + asset.title}</h3>
                    <form onSubmit={place} key={selection + scene.mode + asset.id}>
                      {scene.mode !== 'free' && (
                        <select name="zone" defaultValue={node?.zone}>
                          <option value="BERM_TOP">Berm top · automatic seat</option>
                          <option value="TRENCH_FLOOR">Floor · protect 32 mm lane</option>
                        </select>
                      )}
                      {scene.mode !== 'free' && <small>XY centre in mm · Z follows surface</small>}
                      <Vector
                        id="Position"
                        value={node?.pose.move ?? [0, scene.mode === 'free' ? 0 : 42, 0]}
                      />
                      <Vector id="Angles" value={node?.pose.degrees} />
                      <Vector id="Factors" value={node?.pose.scale ?? [1, 1, 1]} />
                      <label>
                        Grid mm · 0 off
                        <input name="grid" type="number" defaultValue="0" min="0" step="any" />
                      </label>
                      <div className="row">
                        <button>{node ? 'Update' : 'Place part'}</button>
                        {node && (
                          <button
                            type="button"
                            onClick={() => {
                              change({ ...scene, nodes: scene.nodes.filter((n) => n !== node) })
                              select('')
                            }}
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    </form>
                    {scene.mode !== 'free' && (
                      <details>
                        <summary>Scatter on berms</summary>
                        <form
                          onSubmit={(e) => {
                            e.preventDefault()
                            const f = new FormData(e.currentTarget)
                            void task(async (_, signal) => {
                              const result = await run<Scene>(
                                {
                                  action: 'scatter',
                                  scene,
                                  asset: asset.id,
                                  count: Number(f.get('count')),
                                  seed: Number(f.get('seed')),
                                },
                                signal,
                                say,
                              )
                              await show({ ...state, scene: result }, signal)
                              return (
                                'Placed ' +
                                (result.nodes.length - scene.nodes.length) +
                                ' collision-free parts.'
                              )
                            })
                          }}
                        >
                          <label>
                            Seed
                            <input type="number" name="seed" defaultValue="55" />
                          </label>
                          <label>
                            Count
                            <input type="number" name="count" min="1" max="24" defaultValue="3" />
                          </label>
                          <button>Scatter {asset.title}</button>
                        </form>
                      </details>
                    )}
                  </>
                )}
              </>
            )}
            <h3>Export {view === 'scene' ? 'scene' : 'part'}</h3>
            <select
              aria-label="Export mode"
              value={mode}
              onChange={(e) => choose(e.target.value as Classification)}
            >
              <option value="strict">Strict support-free</option>
              <option value="conventional">Conventional FDM · 0.4 mm</option>
              <option value="detail">Detail FDM · 0.2 mm</option>
              <option value="separate">Separate parts · ZIP</option>
              {view === 'scene' && scene.mode !== 'free' && (
                <>
                  <option value="hybrid">Strict hybrid · ZIP</option>
                  <option value="project">Guided editor project</option>
                </>
              )}
            </select>
            <button className="primary" onClick={() => output(view === 'asset')}>
              <Download />
              Validate &amp; download
            </button>
            <p>
              {['conventional', 'detail', 'separate'].includes(mode) ? 'Supports may be required. ' : ''}
              Slice and test fit before batch printing.
            </p>
          </aside>
        </main>
      </fieldset>
      <footer className={failure ? 'warn' : ''}>
        <i className={busy ? 'busy' : ''} />
        <span role="status">{status}</span>
        {busy && <button onClick={() => controller.current?.abort()}>Cancel</button>}
      </footer>
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
