import { useId, useRef, useState } from 'react'
import type { MeshData } from '../geometry/buildTile'
import { renderTileStudio } from './tileStudioRenderer'
import './tile-studio.css'

type Lighting = 'ember' | 'moon'
type View = 'isometric' | 'top'
type Capture = { mesh: MeshData; lighting: Lighting; view: View; clay: string; styled: string }

export function TileStudio({ mesh }: { mesh: MeshData }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const titleId = useId()
  const [lighting, setLighting] = useState<Lighting>('ember')
  const [view, setView] = useState<View>('isometric')
  const [split, setSplit] = useState(50)
  const [capture, setCapture] = useState<Capture | null>(null)
  const [failure, setFailure] = useState(false)
  const current = capture?.mesh === mesh && capture.lighting === lighting && capture.view === view ? capture : null

  function photograph() {
    setFailure(false)
    try {
      const pair = renderTileStudio(mesh, lighting, view)
      setCapture({ ...pair, mesh, lighting, view })
    } catch {
      setCapture(null)
      setFailure(true)
    }
  }

  return <>
    <button ref={trigger} type="button" aria-haspopup="dialog" className="ts-trigger" onClick={() => dialog.current?.showModal()}>Tile Studio</button>
    <dialog
      ref={dialog}
      className="ts-dialog"
      aria-labelledby={titleId}
      // Isolate the editor's window shortcuts without cancelling native Escape or range keys.
      onKeyDown={e => e.stopPropagation()}
      onClose={() => { setCapture(null); setFailure(false); trigger.current?.focus() }}
    >
      <div className="ts-head">
        <div><p className="ts-eyebrow">Trenchworks / Preview</p><h2 id={titleId}>Tile Studio</h2></div>
        <button type="button" onClick={() => dialog.current?.close()}>Close</button>
      </div>
      <p className="ts-description">Photograph your tile in two finishes. The lighting changes the picture, not the printable model.</p>
      <div className="ts-controls">
        <label>Lighting<select value={lighting} onChange={e => { setLighting(e.target.value as Lighting); setFailure(false) }}>
          <option value="ember">Ember</option><option value="moon">Moon</option>
        </select></label>
        <label>Camera<select value={view} onChange={e => { setView(e.target.value as View); setFailure(false) }}>
          <option value="isometric">Isometric</option><option value="top">Top down</option>
        </select></label>
        <button type="button" className="ts-primary" onClick={photograph}>Take snapshot</button>
      </div>
      {current ? <>
        <div className="ts-picture" role="img" aria-label={`Tile photograph, ${split}% clay and ${100-split}% styled`}>
          <img alt="" src={current.styled} />
          <img className="ts-clay" alt="" src={current.clay} style={{ clipPath: `inset(0 ${100-split}% 0 0)` }} />
          <span className="ts-line" style={{ left: split + '%' }} />
        </div>
        <label className="ts-split"><span>All styled</span><span>All clay</span>
          <input type="range" min="0" max="100" step="1" value={split} aria-label="Clay and styled comparison" aria-valuetext={`${split}% clay, ${100-split}% styled`} onChange={e => setSplit(Number(e.target.value))} />
        </label>
        <a className="ts-save" href={current.styled} download={`trenchworks-${lighting}-${view}.png`}>Save styled PNG</a>
      </> : <div className="ts-placeholder"> {failure ? 'Snapshot unavailable. Try again in a browser with WebGL enabled.' : capture ? 'The tile or photo settings changed. Take a new snapshot to compare finishes.' : 'Choose your lighting and camera, then take a snapshot.'} </div>}
      <span className="ts-sr" role="status">{failure ? 'Snapshot failed.' : current ? 'Snapshot ready to compare or save.' : 'No current snapshot.'}</span>
    </dialog>
  </>
}
