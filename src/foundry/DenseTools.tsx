import { useEffect, useMemo, useRef, useState } from 'react'
import { Download, Scissors } from 'lucide-react'
import { DENSE_BYTES, DENSE_FACES, type DenseResult } from './dense'
import { note, planesFor, viewOnly, type DenseOp, type EditMessage, type EditResult } from './denseEdit'
import type { V } from './mesh'
import { Viewport, type CutGuide } from './Viewport'

type Props = {
  file: File
  original: DenseResult
  download: (name: string, source: Blob) => void
}
const axes = [0, 1, 2] as const
const xyz = (v: number[]) => v.map((x) => Number(x.toPrecision(7))).join(' × ')
const read = (n: string) => (n.trim() ? Number(n) : NaN)
const midpoint = (a: number, b: number) => String(+((a + b) / 2).toPrecision(8))
function summary(edit: EditResult) {
  return edit.receipt.steps.map(({ axis, mm, side }) =>
    'XYZ'[axis] + (side > 0 ? ' ≥ ' : ' ≤ ') + Number(mm.toPrecision(9))).join(' · ')
}

export function DenseTools({ file, original, download }: Props) {
  const meta = original.meta, reason = viewOnly(meta)
  const [kind, setKind] = useState<DenseOp['kind']>('cut')
  const [axis, setAxis] = useState<0 | 1 | 2>(2)
  const [side, setSide] = useState<1 | -1>(-1)
  const [mm, setMm] = useState(() => midpoint(meta.low[2], meta.high[2]))
  const [box, setBox] = useState(() => [...meta.low, ...meta.high].map(String))
  const [edit, setEdit] = useState<EditResult>()
  const [showResult, show] = useState(false)
  const [busy, working] = useState<{ stage: string; percent: number }>()
  const [error, fail] = useState('')
  const [status, announce] = useState('')
  const task = useRef<Worker | undefined>(undefined)
  useEffect(() => () => {
    task.current?.terminate()
    task.current = undefined
  }, [])

  const op = useMemo<DenseOp>(() => kind === 'cut'
    ? { kind, plane: { axis, mm: read(mm), side } }
    : { kind, low: box.slice(0, 3).map(read) as V, high: box.slice(3).map(read) as V },
  [kind, axis, mm, side, box])
  const shown = showResult && edit ? edit.result : original
  // Progress events must not recreate the renderer or reset orbit/zoom.
  const meshes = useMemo(() => [shown.preview], [shown.preview])
  const guide = useMemo<CutGuide | undefined>(() => {
    if (showResult || reason) return
    const low = [...meta.low] as V, high = [...meta.high] as V
    try {
      for (const p of planesFor(op, meta)) {
        if (op.kind === 'cut') low[p.axis] = high[p.axis] = p.mm
        else (p.side > 0 ? low : high)[p.axis] = p.mm
      }
      return { low, high }
    } catch {
      return undefined
    }
  }, [meta, op, reason, showResult])

  function stop() {
    task.current?.terminate()
    task.current = undefined
    working(undefined)
  }
  function run() {
    if (task.current || reason) return
    fail('')
    announce('')
    show(false)
    try {
      planesFor(op, meta)
      const worker = new Worker(new URL('./denseEdit.worker.ts', import.meta.url), { type: 'module' })
      task.current = worker
      working({ stage: 'Preparing the original', percent: 0 })
      worker.onerror = (e) => {
        if (worker !== task.current) return
        stop()
        fail(e.message || 'Out of working memory or the edit worker stopped. Source unchanged.')
      }
      worker.onmessageerror = () => {
        if (worker !== task.current) return
        stop()
        fail('Could not read the worker response. Source unchanged.')
      }
      worker.onmessage = ({ data }: MessageEvent<EditMessage>) => {
        if (worker !== task.current) return
        if ('stage' in data) working(data)
        else {
          stop()
          if ('error' in data) fail(data.error)
          else {
            setEdit(data.result)
            show(true)
          }
        }
      }
      worker.postMessage({ file, source: meta, op })
    } catch (e) {
      stop()
      fail(e instanceof Error ? e.message : String(e))
    }
  }
  function transfer() {
    const id = crypto.randomUUID()
    const channel = new BroadcastChannel(id)
    const timer = setTimeout(() => channel.close(), 60000)
    channel.onmessage = () => {
      channel.postMessage({ file, hash: meta.hash })
      clearTimeout(timer)
      channel.close()
    }
    window.open('../field/linked/index.html#transfer=' + id, '_blank', 'noopener')
  }
  const output = edit?.receipt.output
  const faces = shown.preview.indices.length / 3
  return (
    <div className="dense-detail">
      <section>
        {faces ? <Viewport meshes={meshes} reset={0} guide={guide} /> :
          <p>No visible triangles. All source faces have zero area.</p>}
        <div className="caption">
          <b>{showResult && edit ? 'Working copy · ' + summary(edit) + ' mm' :
            guide ? 'Original · ' + (kind === 'cut' ? 'cut plane' : 'crop box') : 'Original'}</b>
          <small>Display only · {faces} preview {faces === 1 ? 'face' : 'faces'} · drag to orbit</small>
        </div>
      </section>
      <div className="dense-info">
        <b>{file.name}</b>
        <small>{meta.facets.toLocaleString()} facets · {meta.size.toLocaleString()} bytes</small>
        <small>Source dimensions · {xyz(meta.high.map((v, i) => v - meta.low[i]))} mm</small>
        {reason ? <p role="alert" className="warn" data-testid="view-only">{reason}</p> :
          <>
            <h3>Full-resolution edit</h3>
            <form onSubmit={(e) => { e.preventDefault(); run() }}
              onChange={() => { show(false); fail(''); announce('') }}>
              <fieldset disabled={!!busy}>
                <label>Operation
                  <select aria-label="Dense operation" value={kind}
                    onChange={(e) => setKind(e.target.value as DenseOp['kind'])}>
                    <option value="cut">Plane cut</option>
                    <option value="crop">Crop box</option>
                  </select>
                </label>
                {kind === 'cut' ? <>
                  <label>Axis
                    <select value={axis} onChange={(e) => {
                      const i = Number(e.target.value) as 0 | 1 | 2
                      setAxis(i)
                      setMm(midpoint(meta.low[i], meta.high[i]))
                    }}>
                      {axes.map((i) => <option key={i} value={i}>{'XYZ'[i]}</option>)}
                    </select>
                  </label>
                  <label>Cut at (mm)
                    <input type="number" step="any" value={mm} required
                      onChange={(e) => setMm(e.target.value)} />
                  </label>
                  <input type="range" aria-label="Move plane" min={meta.low[axis]}
                    max={meta.high[axis]} step="any" value={mm || meta.low[axis]}
                    onChange={(e) => setMm(e.target.value)} />
                  <label>Keep
                    <select value={side} onChange={(e) => setSide(Number(e.target.value) as 1 | -1)}>
                      <option value="-1">{'XYZ'[axis]} ≤ cut</option>
                      <option value="1">{'XYZ'[axis]} ≥ cut</option>
                    </select>
                  </label>
                </> : <>
                  <div className="dense-range"><span>mm</span><span>Minimum</span><span>Maximum</span></div>
                  {axes.map((i) => <div key={i} className="dense-range">
                    <span>{'XYZ'[i]}</span>
                    {[i, i + 3].map((j) => <input key={j} type="number" step="any" value={box[j]}
                      required aria-label={'XYZ'[i] + (j < 3 ? ' minimum' : ' maximum')}
                      onChange={(e) => setBox(box.map((n, k) => k === j ? e.target.value : n))} />)}
                  </div>)}
                </>}
                <button className="primary" type="submit">
                  <Scissors />{kind === 'cut' ? 'Cut & cap' : 'Crop & cap'}
                </button>
              </fieldset>
            </form>
            {busy ? <div role="status">
              <small>{busy.stage} · {busy.percent}%</small>
              <progress aria-label="Edit progress" value={busy.percent} max={100} />
              <button onClick={() => { stop(); announce('Edit cancelled. Original unchanged.') }}>
                Cancel edit
              </button>
            </div> : <>
              {error && <p role="alert" className="warn">{error}</p>}
              {status && <small role="status">{status}</small>}
              {!edit && <small>Each edit starts from the original. Open edges or invalid solids block export. No automatic repair.</small>}
            </>}
          </>}
        {edit && output && !busy && <div className="dense-receipt" data-testid="edit-receipt">
          <b>{showResult ? 'Verified working copy' : 'Last verified copy'}</b>
          <small>{summary(edit)} mm · {(edit.receipt.ms.total / 1000).toFixed(1)} s</small>
          <small>{output.facets.toLocaleString()} facets · {output.shells} closed {output.shells === 1 ? 'shell' : 'shells'}</small>
          <small>{output.retained.toLocaleString()} interior faces byte-identical</small>
          <small>{note}</small>
          <button className="primary" onClick={() => download(edit.result.meta.name, edit.file)}>
            <Download />Save working STL
          </button>
          <div className="row">
            <button onClick={() => show(!showResult)}>{showResult ? 'Show original' : 'Show result'}</button>
            <button onClick={() => download(edit.result.meta.name + '.json',
              new Blob([JSON.stringify(edit.receipt, null, 2)], { type: 'application/json' }))}>
              Save receipt
            </button>
          </div>
        </div>}
        <h3>Immutable original</h3>
        <small>Min {xyz(meta.low)}</small>
        <small>Max {xyz(meta.high)}</small>
        <small>{meta.degenerate.toLocaleString()} zero-area facets · SHA-256</small>
        <code>{meta.hash}</code>
        <button onClick={() => download(file.name, file)}><Download />Save original</button>
        {meta.facets <= DENSE_FACES && file.size <= DENSE_BYTES ?
          <button onClick={transfer}>Place original in Field Studio ↗</button> :
          <small>Field Studio links are limited to 5 million facets and 256 MiB.</small>}
        <small>Closing discards unsaved working copies. The library and scene remain unchanged.</small>
      </div>
    </div>
  )
}
