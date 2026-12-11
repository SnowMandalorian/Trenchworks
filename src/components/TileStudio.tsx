import { useEffect, useId, useRef, useState } from 'react'
import type { MeshData } from '../geometry/buildTile'
import { renderTileStudio, studioSizes, type StudioSize } from './tileStudioRenderer'
import './tile-studio.css'

type Lighting = 'ember' | 'moon' | 'overcast'
type View = 'isometric' | 'top'
type Capture = { serial: number; mesh: MeshData; lighting: Lighting; view: View; size: StudioSize } & ReturnType<typeof renderTileStudio>

/** Separate keyed instance per capture; a late encoder completion never revives a stale download. */
function ContactSheet({ capture }: { capture: Capture }) {
  const [state, setState] = useState<'idle' | 'working' | 'ready' | 'failed'>('idle')
  const [url, setUrl] = useState('')
  const lifetime = useRef({ active: true, url: '' })
  const help = useId()
  useEffect(() => {
    const run = lifetime.current
    run.active = true
    return () => { run.active = false; if (run.url) URL.revokeObjectURL(run.url) }
  }, [])
  async function prepare() {
    if (state === 'working' || state === 'ready') return
    setState('working')
    const run = lifetime.current
    try {
      const load = async (src: string) => {
        const image = new Image(); image.src = src; await image.decode()
        if (image.naturalWidth !== capture.width || image.naturalHeight !== capture.height) throw Error()
        return image
      }
      const [clay, styled] = await Promise.all([load(capture.clay), load(capture.styled)])
      if (!run.active) return
      const canvas = document.createElement('canvas')
      canvas.width = capture.width * 2; canvas.height = capture.height
      const context = canvas.getContext('2d')
      if (!context) throw Error()
      context.drawImage(clay, 0, 0); context.drawImage(styled, capture.width, 0)
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
      if (!run.active) return
      if (!blob) throw Error()
      run.url = URL.createObjectURL(blob); setUrl(run.url); setState('ready')
    } catch { if (run.active) setState('failed') }
  }
  return <div className="ts-contact">
    <p id={help}>Side by side: clay on the left, styled on the right. {capture.width * 2} × {capture.height} pixels, no cropping.</p>
    <button type="button" onClick={prepare} aria-disabled={state === 'working' || state === 'ready'} aria-describedby={help}>Prepare contact sheet</button>
    {state === 'ready' && <a className="ts-save" href={url} download={`trenchworks-clay-${capture.lighting}-${capture.view}-${capture.width * 2}w.png`}>Save contact sheet PNG</a>}
    <span role="status">{state === 'failed' ? 'Could not prepare the sheet. Try again or save the individual PNGs.' : state === 'working' ? 'Preparing sheet…' : state === 'ready' ? 'Contact sheet ready to save.' : ''}</span>
  </div>
}

export function TileStudio({ mesh }: { mesh: MeshData }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const titleId = useId()
  const serial = useRef(0)
  const [lighting, setLighting] = useState<Lighting>('ember')
  const [view, setView] = useState<View>('isometric')
  const [size, setSize] = useState<StudioSize>('standard')
  const [split, setSplit] = useState(50)
  const [capture, setCapture] = useState<Capture | null>(null)
  const [recipe, setRecipe] = useState('')
  const [notice, setNotice] = useState('')
  const recipeField = useRef<HTMLInputElement>(null)
  const encode = () => `TW-PHOTO/1:${lighting}:${view}:${size}`
  function applyRecipe() {
    const match = /^TW-PHOTO\/1:(ember|moon|overcast):(isometric|top):(standard|large)$/.exec(recipe.trim())
    if (!match) { setNotice('Unrecognized recipe. Your settings have not changed.'); return }
    setLighting(match[1] as Lighting); setView(match[2] as View); setSize(match[3] as StudioSize)
    setCapture(null); setFailure(false); setNotice('Recipe applied. Take a new snapshot.')
  }
  async function copyRecipe() {
    const code = encode()
    setRecipe(code)
    try { await navigator.clipboard.writeText(code); setNotice('Recipe copied.') }
    catch { recipeField.current?.focus(); recipeField.current?.select(); setNotice('Select and copy the recipe text manually.') }
  }
  const [failure, setFailure] = useState(false)
  const current = capture?.mesh === mesh && capture.lighting === lighting && capture.view === view && capture.size === size ? capture : null

  function photograph() {
    setFailure(false)
    try {
      const pair = renderTileStudio(mesh, lighting, view, size)
      setCapture({ ...pair, serial: ++serial.current, mesh, lighting, view, size })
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
      onClose={() => { setCapture(null); setNotice(''); setFailure(false); trigger.current?.focus() }}
    >
      <div className="ts-head">
        <div><p className="ts-eyebrow">Trenchworks / Preview</p><h2 id={titleId}>Tile Studio</h2></div>
        <button type="button" onClick={() => dialog.current?.close()}>Close</button>
      </div>
      <p className="ts-description">Photograph your tile in two finishes. The lighting changes the picture, not the printable model.</p>
      <div className="ts-controls">
        <label>Lighting<select value={lighting} onChange={e => { setCapture(null); setNotice(''); setLighting(e.target.value as Lighting); setFailure(false) }}>
          <option value="ember">Ember</option><option value="moon">Moon</option><option value="overcast">Overcast</option>
        </select></label>
        <label>Camera<select value={view} onChange={e => { setCapture(null); setNotice(''); setView(e.target.value as View); setFailure(false) }}>
          <option value="isometric">Isometric</option><option value="top">Top down</option>
        </select></label>
        <label>PNG size<select value={size} onChange={e => { setCapture(null); setNotice(''); setSize(e.target.value as StudioSize); setFailure(false) }}>
          {Object.entries(studioSizes).map(([key, value]) => <option key={key} value={key}>{value.width} × {value.height}</option>)}
        </select></label>
        <button type="button" className="ts-primary" onClick={photograph}>Take snapshot</button>
      </div>
      <details className="ts-recipe">
        <summary>Capture recipe</summary>
        <p>Copy this setup to reuse it on another tile. It contains only the lighting, camera and PNG size.</p>
        <label>Recipe code<input ref={recipeField} value={recipe} autoComplete="off" spellCheck={false} maxLength={80}
          placeholder="Paste a TW-PHOTO recipe" onChange={e => { setRecipe(e.target.value); setNotice('') }} /></label>
        <div className="ts-recipe-buttons"><button type="button" onClick={copyRecipe}>Copy current recipe</button>
          <button type="button" onClick={applyRecipe}>Apply recipe</button></div>
        <span role="status">{notice}</span>
      </details>
      {current ? <>
        <div className="ts-picture" role="img" aria-label={`Tile photograph, ${split}% clay and ${100-split}% styled`}>
          <img alt="" src={current.styled} />
          <img className="ts-clay" alt="" src={current.clay} style={{ clipPath: `inset(0 ${100-split}% 0 0)` }} />
          <span className="ts-line" style={{ left: split + '%' }} />
        </div>
        <label className="ts-split"><span>All styled</span><span>All clay</span>
          <input type="range" min="0" max="100" step="1" value={split} aria-label="Clay and styled comparison" aria-valuetext={`${split}% clay, ${100-split}% styled`} onChange={e => setSplit(Number(e.target.value))} />
        </label>
        <p className="ts-caption">{current.width} × {current.height} pixels · Both downloads use the full frame, not the comparison slider.</p>
        <div className="ts-downloads">
          <a className="ts-save" href={current.styled} download={`trenchworks-${lighting}-${view}-${current.width}w.png`}>Save styled PNG</a>
          <a className="ts-save" href={current.clay} download={`trenchworks-clay-${view}-${current.width}w.png`}>Save clay PNG</a>
        </div>
        <ContactSheet key={current.serial} capture={current} />
      </> : <div className="ts-placeholder"> {failure ? 'Snapshot unavailable. Try the smaller PNG size or a browser with WebGL enabled.' : capture ? 'The tile or photo settings changed. Take a new snapshot to compare finishes.' : 'Choose your lighting and camera, then take a snapshot.'} </div>}
      <span className="ts-sr" role="status">{failure ? 'Snapshot failed.' : current ? 'Snapshot ready to compare or save.' : 'No current snapshot.'}</span>
    </dialog>
  </>
}
