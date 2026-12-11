import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import {
  Layers3,
  Download,
  Undo2,
  Redo2,
  PersonStanding,
  ChevronDown,
  Boxes,
  Box,
  SlidersHorizontal,
  Magnet,
  Footprints,
  AlignHorizontalDistributeCenter,
  RotateCw,
  Trash2,
  MousePointer2,
  Check,
  Ruler,
  Plus,
  X,
} from 'lucide-react'
import { useDesigner } from '../editor/useDesigner'
import { anchors, reconcile, valid } from '../editor/placement'
import { importedPropFit } from '../editor/propFit'
import { PrintDiagnosticsDialog } from '../components/PrintDiagnosticsDialog'
import { TileStudio } from '../components/TileStudio'
import { Workspace } from '../viewport/Workspace'
import {
  SHAPES,
  LIBRARY,
  zoneLabels,
  STEP_DEPTH_MM,
  MAGNET_SOCKET_DIAMETER_MM,
  type Kind,
  type Tile,
  type Anchor,
} from '../geometry/profile'
import './styles.css'
import {SurfacePanel} from './SurfacePanel'
import {ImportPanel} from './ImportPanel'
import {CompleteTileLibrary} from './CompleteTileLibrary'
function Slider({
  label,
  value,
  min,
  max,
  change,
  end,
  disabled = false,
}: {
  label: string
  value: number
  min: number
  max: number
  change: (v: number) => void
  end: () => void
  disabled?: boolean
}) {
  return (
    <label className="slider">
      <span>
        {label}
        <output>
          {value} <small>mm</small>
        </output>
      </span>
      <input
        aria-label={label}
        type="range"
        min={min}
        max={max}
        step={1}
        value={value}
        disabled={disabled}
        onChange={(e) => change(+e.target.value)}
        onBlur={end}
        style={
          {
            '--fill': ((value - min) / (max - min)) * 100 + '%',
          } as React.CSSProperties
        }
      />
      <span className="ticks">
        <small>{min} mm</small>
        <small>{max} mm</small>
      </span>
    </label>
  )
}
function Switch({
  label,
  desc,
  checked,
  change,
  icon,
  disabled = false,
}: {
  label: string
  desc: string
  checked: boolean
  change: () => void
  icon: React.ReactNode
  disabled?: boolean
}) {
  return (
    <button
      className="switch-row"
      role="switch"
      aria-label={label}
      aria-checked={checked}
      onClick={change}
      disabled={disabled}
    >
      <span className="feature-icon">{icon}</span>
      <span className="switch-label">
        {label}
        <small>{desc}</small>
      </span>
      <span className={'switch ' + (checked ? 'on' : '')}>
        <i />
      </span>
    </button>
  )
}
export default function App() {
  const d = useDesigner()
  return <Editor key={d.session} d={d}/>
}
function Editor({d}:{d:ReturnType<typeof useDesigner>}) {
  const fileInput=useRef<HTMLInputElement>(null)
  const t = d.tile,
    [armed, setArmed] = useState<Kind | null>(null),
    [selected, setSelected] = useState<string | null>(null),
    [scale, setScale] = useState(false)
  const [mobile, setMobile] = useState<'parts' | 'tile' | null>(null)
  const kinds=Object.keys(LIBRARY) as Kind[]
  const newestImport = (Object.keys(d.library ?? {}) as Kind[]).filter(k => k.startsWith('import-')).pop()
  const [recentImport, setRecentImport] = useState<Kind | null>(null)
  const lastImport=useRef(newestImport)
  useEffect(() => {
    if(lastImport.current!==newestImport){lastImport.current=newestImport;setRecentImport(newestImport ?? null)}
  }, [newestImport])
  const fitKind = recentImport ?? armed
  const fit = useMemo(() => fitKind ? importedPropFit(t, fitKind) : null, [t, fitKind])
  const prop = t.props.find((p) => p.id === selected),
    empty = t.shape === 'No Man’s Land'
  const change = (patch: Partial<Tile>, slider = false) => {
    const next = reconcile({ ...t, ...patch })
    d.commit(next, slider)
    if (next.props.length < t.props.length)
      d.setMessage('Props that no longer fit were removed. Undo restores them.')
  }
  const place = useCallback(
    (a: Anchor, k: Kind) => {
      if (!valid(t, k, a)) return
      const id = crypto.randomUUID()
      d.commit({ ...t, props: [...t.props, { ...a, kind: k, id }] })
      setRecentImport(null)
      setSelected(id)
      setArmed(null)
    },
    [t, d.commit],
  )
  const remove = () => {
    if (prop) {
      change({ props: t.props.filter((p) => p.id !== selected) })
      setSelected(null)
    }
  }
  const rotate = () => {
    if (!prop || !LIBRARY[prop.kind].allowRotate90) return
    const p = { ...prop, q: (prop.q + 1) % 4 }
    if (valid(t, p.kind, p, prop.id))
      change({ props: t.props.map((o) => (o.id === p.id ? p : o)) })
    else d.setMessage('There isn’t enough room to rotate this prop here.')
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      // Inert controls do not suppress key events on window; consult the
      // synchronous lock so even a key arriving before React renders is ignored.
      if (d.isOpening()) return
      const typing =
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLSelectElement
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        if (e.shiftKey) d.redo()
        else d.undo()
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault()
        d.redo()
      } else if (e.key === 'Escape') {
        setRecentImport(null)
        setArmed(null)
        setSelected(null)
        setMobile(null)
      } else if (
        !typing &&
        (e.key === 'Delete' || e.key === 'Backspace') &&
        prop
      ) {
        e.preventDefault()
        remove()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  const arm = (k: Kind) => {
    setRecentImport(null)
    setArmed(k)
    setSelected(null)
    // Keep the parts panel open when a mobile user needs the fit guidance.
    if (mobile !== 'parts' || !(fitKind === k ? fit : importedPropFit(t, k))) setMobile(null)
    d.setMessage('')
  }
  const choose = (id: string | null) => {
    if (id) setRecentImport(null)
    setSelected(id)
  }
  const firstAnchor = () => {
    if (armed) {
      const spots = anchors(t, armed)
      spots.sort((a, b) => a.x * a.x + a.y * a.y - b.x * b.x - b.y * b.y)
      if (spots[0]) place(spots[0], armed)
      else d.setMessage('No open space for that prop on this tile.')
    }
  }
  return (
    <div className="shell">
      <header className="top" inert={d.opening}>
        <div className="brand">
          <span className="brandmark">
            <Layers3 size={24} strokeWidth={2.6} />
          </span>
          <strong>Trenchworks <small style={{fontSize:10,opacity:.7}} title="Integration candidate; print qualification pending">v0.2 RC</small></strong>
          <a href="./src/battlefield/index.html" target="_blank" rel="noopener noreferrer" style={{color:"inherit",fontSize:12}}>Battlefield Designer</a>
        </div>
        <div className="shape-control">
          <span className="shape-icon">
            <Box size={18} />
          </span>
          <div>
            <small>Tile shape</small>
            <select
              aria-label="Tile shape"
              value={t.shape}
              onChange={(e) => {
                change({ shape: e.target.value as Tile['shape'] })
                setArmed(null)
              }}
            >
              {SHAPES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
          <ChevronDown size={14} />
        </div>
        <div className="top-actions">
          <div className="history">
            <button
              title="Undo (Ctrl+Z)"
              aria-label="Undo"
              onClick={d.undo}
              disabled={!d.canUndo}
            >
              <Undo2 />
            </button>
            <button
              title="Redo (Ctrl+Shift+Z)"
              aria-label="Redo"
              onClick={d.redo}
              disabled={!d.canRedo}
            >
              <Redo2 />
            </button>
          </div>
          <button
            className={'scale-btn ' + (scale ? 'on' : '')}
            aria-pressed={scale}
            onClick={() => setScale(!scale)}
          >
            <PersonStanding size={17} />
            <span>Scale reference</span>
          </button>
          <button
            className="export"
            disabled={!d.ready || d.saving}
            onClick={()=>d.exportStl(false)}
          >
            <Download size={16} />
            {d.saving ? 'Exporting…' : 'Export Fused STL'}
          </button>
        </div>
      </header>
      <div className="mobile-tabs" inert={d.opening}>
        <button
          onClick={() => setMobile((m) => (m === 'parts' ? null : 'parts'))}
        >
          <Boxes /> Parts library
        </button>
        <button
          onClick={() => setMobile((m) => (m === 'tile' ? null : 'tile'))}
        >
          <SlidersHorizontal /> Tile inspector
        </button>
      </div>
      <main className="workbench" inert={d.opening}>
        <aside
          className={
            'library panel ' + (mobile === 'parts' ? 'mobile-open' : '')
          }
        >
          <div className="panel-title">
            <Boxes />
            <h2>Parts library</h2>
            <span className="count">{String(kinds.length).padStart(2,'0')}</span>
          </div>
          <p className="panel-lead">
            Pick a part, then click the tile to place it.
          </p>
          <CompleteTileLibrary/>
          <ImportPanel busy={d.importing} submit={d.importFile}/>
          <div aria-live="polite" aria-atomic="true">
            {fit && fitKind && <p className="fit-warning" data-testid="prop-fit-warning">
              <strong>{LIBRARY[fitKind].label}: no open snap position on {zoneLabels[fit.zone]}.</strong>{' '}
              {fit.suggestedSizeMm !== null
                ? `Re-import with the same mounting face and a longest dimension of ${fit.suggestedSizeMm} mm; that size has an open position on this tile.`
                : fit.zone === 'FIRING_STEP' && !t.step
                  ? 'Choose a trench tile with the firing step enabled, or re-import for a different snap surface.'
                  : 'Try freeing space on this surface, or re-import the prop with a smaller longest dimension or a different snap surface.'}
            </p>}
          </div>
          <div className="card-grid">
            {kinds.map((k) => (
              <button
                key={k}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData('text/plain', k)
                  e.dataTransfer.effectAllowed = 'copy'
                  arm(k)
                }}
                onClick={() => (armed === k ? setArmed(null) : arm(k))}
                aria-pressed={armed === k}
                className={'part-card ' + (armed === k ? 'chosen' : '')}
              >
                <div className="part-img">
                  {d.thumbs[k] ? (
                    <img alt="" src={d.thumbs[k]} />
                  ) : (
                    <Box size={27} />
                  )}
                  <span className="card-add">
                    {armed === k ? <Check size={11} /> : <Plus size={11} />}
                  </span>
                </div>
                <strong>{LIBRARY[k].label}</strong>
                <small>
                  {k === 'crates'
                    ? 'Flat surfaces'
                    : zoneLabels[LIBRARY[k].allowedZones[0]]}
                </small>
              </button>
            ))}
          </div>
          {armed && (
            <div className="arm-actions">
              <button onClick={firstAnchor}>
                <Plus size={14} /> Auto-place part
              </button>
              <button
                aria-label="Cancel placement"
                onClick={() => setArmed(null)}
              >
                <X size={15} />
              </button>
            </div>
          )}
          <div className="library-foot">
            <MousePointer2 size={16} />
            <div>
              <strong>Snap placement</strong>
              <p>Parts align to compatible surfaces automatically.</p>
            </div>
          </div>
        </aside>
        <div className="ts-workspace">
          <Workspace
            tile={t}
            mesh={d.mesh}
            library={d.library}
            armed={armed}
            selected={selected}
            scale={scale}
            ready={d.ready}
            onSelect={choose}
            onPlace={place}
          />
          {d.ready && d.mesh && <TileStudio mesh={d.mesh} />}
        </div>
        <aside
          className={
            'inspector panel ' + (mobile === 'tile' ? 'mobile-open' : '')
          }
        >
          <div className="panel-title">
            <SlidersHorizontal />
            <h2>Tile inspector</h2>
          </div>
          <PrintDiagnosticsDialog/>
          <section className="ins-section">
            <h3>Editable project</h3>
            <p>Save your tile and all imported parts together. Open the file to keep editing later.</p>
            <button className="rotate-tile" onClick={d.saveProject} disabled={!d.ready||!d.library||d.opening||d.importing||d.saving}>Save project</button>
            <button className="rotate-tile" onClick={()=>fileInput.current?.click()} disabled={!d.library||d.opening||d.importing||d.saving}>Open project…</button>
            <input ref={fileInput} hidden type="file" accept=".json,.trenchworks" aria-label="Editable project file" onChange={e=>{
              const file=e.target.files?.[0]; e.target.value=''; if(file)void d.openProject(file)
            }}/>
          </section>
          <section className="ins-section">
            <h3>
              Dimensions <Ruler />
            </h3>
            <Slider
              label="Tile size"
              value={t.size}
              min={110}
              max={160}
              change={(v) => change({ size: v }, true)}
              end={d.endGesture}
            />
            <Slider
              label="Trench inner width"
              value={t.width}
              min={48}
              max={70}
              change={(v) => change({ width: v }, true)}
              end={d.endGesture}
              disabled={empty}
            />
            <Slider
              label="Wall height"
              value={t.height}
              min={24}
              max={48}
              change={(v) => change({ height: v }, true)}
              end={d.endGesture}
            />
          </section>
          <SurfacePanel tile={t} change={change} end={d.endGesture}/>
          <section className="ins-section features">
            <h3>
              Tile features <Layers3 />
            </h3>
            <Switch
              label="Duckboards"
              desc="Inset floor planks"
              checked={!empty && t.boards}
              disabled={empty}
              icon={<AlignHorizontalDistributeCenter />}
              change={() => change({ boards: !t.boards })}
            />
            <Switch
              label="Firing step"
              desc="Raised ledge along one wall"
              checked={!empty && t.step}
              disabled={empty}
              icon={<Footprints />}
              change={() => change({ step: !t.step })}
            />
            {t.step && !empty && (
              <div className="clear-floor">
                <Ruler size={14} /> Clear floor{' '}
                <strong>{t.width - STEP_DEPTH_MM} mm</strong>
              </div>
            )}
            <Switch
              label="Magnet sockets"
              desc={'6 × 2 mm magnets · Ø ' + MAGNET_SOCKET_DIAMETER_MM + ' mm'}
              checked={t.sockets}
              icon={<Magnet />}
              change={() => change({ sockets: !t.sockets })}
            />
          </section>
          <section className="ins-section selected">
            <h3>
              Selected part <MousePointer2 />
            </h3>
            {t.props.length > 0 && (
              <select
                aria-label="Select placed part"
                value={prop?.id ?? ''}
                onChange={(e) => {
                  setRecentImport(null)
                  setSelected(e.target.value || null)
                  setArmed(null)
                }}
              >
                <option value="">Select a placed part</option>
                {t.props.map((p, i) => (
                  <option key={p.id} value={p.id}>
                    {i + 1}. {LIBRARY[p.kind].label}
                  </option>
                ))}
              </select>
            )}
            {prop ? (
              <div className="prop-buttons">
                <button
                  onClick={rotate}
                  disabled={!LIBRARY[prop.kind].allowRotate90}
                >
                  <RotateCw size={14} /> Rotate 90°
                </button>
                <button onClick={remove}>
                  <Trash2 size={14} /> Delete
                </button>
              </div>
            ) : (
              <p>Click a part on the tile to edit it.</p>
            )}
          </section>
          <div id="export-check-hint">
            <small>STL geometry is checked on export. Test physical fit on your printer.</small>
            {!t.props.length && <p>Place a part on the tile to enable Hybrid Export.</p>}
          </div>
          <button aria-describedby="export-check-hint" className="hybrid export" disabled={!d.ready||d.saving||!t.props.length} onClick={()=>d.exportStl(true)} title="Download both STL files as a ZIP"><Download size={15}/> Hybrid Export <small>0.4 base + 0.2 props</small></button>
          <button
            className="rotate-tile"
            onClick={() => change({ turn: (t.turn + 1) % 4 })}
          >
            <RotateCw size={14} /> Rotate tile 90° <span>{t.turn * 90}°</span>
          </button>
        </aside>
      </main>
      <footer>
        <span role="status">
          <i className={'live-dot ' + (!d.ready ? 'busy' : '')} />
          {d.message || (d.ready ? 'Preview ready' : 'Building preview…')}
        </span>
        <span className="footer-info">
          <Box />
          {t.size} × {t.size} mm <b /> {t.props.length}{' '}
          {t.props.length === 1 ? 'part' : 'parts'} <b /> Units: mm
        </span>
      </footer>
    </div>
  )
}
