import { useEffect, useRef, useState } from 'react'
import { ScanEye, X } from 'lucide-react'
import type { DenseMessage, DenseResult } from './dense'
import { DenseTools } from './DenseTools'

type Props = { download: (name: string, source: Blob) => void }

export function DenseSTL({ download, source, setSource }: Props & {
  source?: File
  setSource: (file?: File) => void
}) {
  const picker = useRef<HTMLInputElement>(null)
  return (
    <>
      <button
        className="dense-open"
        onClick={() => picker.current?.click()}
        title="Binary STL · inspect original, cut and crop at full resolution"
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
      worker.postMessage({ blob: file, name: file.name, lane: 'editor' })
    } catch (e) {
      fail(String(e))
    }
    return () => {
      stop()
      element.close()
    }
  }, [file])

  return (
    <dialog
      ref={dialog}
      className="dense-dialog"
      aria-labelledby="reference-title"
      onCancel={close}
    >
      <div className="row">
        <h2 id="reference-title">Dense STL · Cut &amp; crop</h2>
        <div className="fill" />
        <button onClick={close}>
          <X />
          {result || error ? 'Close' : 'Cancel'}
        </button>
      </div>
      {result ? (
        <DenseTools file={file} original={result} download={download} />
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
