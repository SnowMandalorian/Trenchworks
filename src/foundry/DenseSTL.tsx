import { useEffect, useRef, useState } from 'react'
import { Download, ScanEye, X } from 'lucide-react'
import type { DenseMessage, DenseResult } from './dense'
import { Viewport } from './Viewport'

type Props = { download: (name: string, source: Blob) => void }

export function DenseSTL({ download }: Props) {
  const picker = useRef<HTMLInputElement>(null)
  const [source, setSource] = useState<File>()
  return (
    <>
      <button
        className="dense-open"
        onClick={() => picker.current?.click()}
        title="Reference only · binary STL · 256 MiB · 5 million facets"
      >
        <ScanEye /> Open Dense STL
      </button>
      <input
        hidden
        ref={picker}
        type="file"
        accept=".stl"
        aria-label="Dense STL file"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) setSource(file)
        }}
      />
      {source && (
        <ReferenceDialog file={source} download={download} close={() => setSource(undefined)} />
      )}
    </>
  )
}

const xyz = (values: number[]) => values.map((v) => Number(v.toPrecision(7))).join(' × ')

function ReferenceDialog({ file, download, close }: Props & { file: File; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [result, setResult] = useState<DenseResult>()
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState('')
  useEffect(() => {
    const element = dialog.current!
    element.showModal()
    let worker: Worker | undefined
    function stop() {
      worker?.terminate()
      worker = undefined
    }
    function fail(message: string) {
      if (element.open) setError(message)
      stop()
    }
    try {
      worker = new Worker(new URL('./dense.worker.ts', import.meta.url), { type: 'module' })
      worker.onerror = (e) => fail(e.message || 'Could not start the dense STL reader.')
      worker.onmessageerror = () => fail('Could not read the reference preview.')
      worker.onmessage = ({ data }: MessageEvent<DenseMessage>) => {
        if (!worker || !element.open) return
        if ('progress' in data) setProgress(data.progress)
        else if ('error' in data) fail(data.error)
        else {
          stop()
          setResult(data.result)
        }
      }
      worker.postMessage({ blob: file, name: file.name })
    } catch (e) {
      fail(String(e))
    }
    return () => {
      stop()
      element.close()
    }
  }, [file])

  const meta = result?.meta
  return (
    <dialog
      ref={dialog}
      className="dense-dialog"
      aria-labelledby="reference-title"
      onCancel={close}
    >
      <div className="row">
        <h2 id="reference-title">Reference preview</h2>
        <div className="fill" />
        <button onClick={close}>
          <X />
          {result || error ? 'Close' : 'Cancel'}
        </button>
      </div>
      {meta && result ? (
        <div className="dense-detail">
          <section>
            {result.preview.indices.length ? (
              <Viewport meshes={[result.preview]} reset={0} />
            ) : (
              <p>No visible triangles. All source faces have zero area.</p>
            )}
            <div className="caption">
              <small>
                Display only · {result.preview.indices.length / 3} preview{' '}
                {result.preview.indices.length === 3 ? 'face' : 'faces'}
              </small>
            </div>
          </section>
          <div className="dense-info">
            <b>{file.name}</b>
            <p>
              Read-only · No editing or print qualification. The preview may omit small details and
              separate shells.
            </p>
            <h3>Source dimensions · mm</h3>
            <b>{xyz(meta.high.map((v, i) => v - meta.low[i]))}</b>
            <small>Min {xyz(meta.low)}</small>
            <small>Max {xyz(meta.high)}</small>
            <h3>Binary STL</h3>
            <div>{meta.facets.toLocaleString()} facets</div>
            <div>{meta.size.toLocaleString()} bytes</div>
            <small>{meta.degenerate.toLocaleString()} zero-area facets</small>
            <h3>Source SHA-256</h3>
            <code>{meta.hash}</code>
            <button className="primary" onClick={() => download(file.name, file)}>
              <Download />
              Save original
            </button>
            <button
              onClick={() => {
                const id = crypto.randomUUID()
                const channel = new BroadcastChannel(id)
                const timer = setTimeout(() => channel.close(), 60000)
                channel.onmessage = () => {
                  channel.postMessage({ file, hash: meta.hash })
                  clearTimeout(timer)
                  channel.close()
                }
                window.open('../field/linked/index.html#transfer=' + id, '_blank', 'noopener')
              }}
            >
              Place original in Field Studio ↗
            </button>
            <small>
              Original bytes only. Closing this preview leaves the library and scene unchanged.
            </small>
          </div>
        </div>
      ) : error ? (
        <p role="alert" className="warn">
          {error}
        </p>
      ) : (
        <>
          <b>{file.name}</b>
          <p role="status">
            {progress < 50 ? 'Checking geometry and hashing' : 'Building preview'} · {progress}%
          </p>
          <progress aria-label="Dense STL progress" value={progress} max={100} />
        </>
      )}
    </dialog>
  )
}
