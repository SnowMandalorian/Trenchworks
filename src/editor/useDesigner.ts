import { useCallback, useEffect, useRef, useState } from 'react'
import { initialTile, type Kind, type Tile } from '../geometry/profile'
import type { MeshData } from '../geometry/buildTile'
import type { Reply, Request } from '../workers/protocol'
import { makeThumbnails } from '../viewport/rendering'
export function useDesigner() {
  const [tile, setTile] = useState(initialTile),
    current = useRef(tile),
    past = useRef<Tile[]>([]),
    future = useRef<Tile[]>([]),
    gesture = useRef(false),
    revision = useRef(0)
  const [mesh, setMesh] = useState<MeshData>(),
    [ready, setReady] = useState(false),
    [saving, setSaving] = useState(false),
    [message, setMessage] = useState('')
  const [library, setLibrary] = useState<Record<Kind, MeshData>>(),
    [thumbs, setThumbs] = useState<Partial<Record<Kind, string>>>({})
  const worker = useRef<Worker | null>(null)
  const publish = useCallback((next: Tile) => {
    revision.current++
    current.current = next
    setTile(next)
    setReady(false)
    setMessage('')
  }, [])
  const commit = useCallback(
    (next: Tile, slider = false) => {
      if (JSON.stringify(next) === JSON.stringify(current.current)) return
      if (!slider || !gesture.current) {
        past.current = [...past.current.slice(-79), current.current]
        future.current = []
      }
      gesture.current = slider
      publish(next)
    },
    [publish],
  )
  const undo = useCallback(() => {
    const t = past.current.pop()
    if (t) {
      future.current.push(current.current)
      gesture.current = false
      publish(t)
    }
  }, [publish])
  const redo = useCallback(() => {
    const t = future.current.pop()
    if (t) {
      past.current.push(current.current)
      gesture.current = false
      publish(t)
    }
  }, [publish])
  const endGesture = useCallback(() => {
    gesture.current = false
  }, [])
  useEffect(() => {
    window.addEventListener('pointerup', endGesture)
    window.addEventListener('keyup', endGesture)
    const w = new Worker(
      new URL('../workers/geometry.worker.ts', import.meta.url),
      { type: 'module' },
    )
    worker.current = w
    w.onmessage = (e: MessageEvent<Reply>) => {
      const m = e.data
      if (m.action === 'library') {
        setLibrary(m.items)
        try {
          setThumbs(makeThumbnails(m.items))
        } catch {
          setMessage('3D library previews unavailable.')
        }
      }
      if (m.action === 'build' && m.revision === revision.current) {
        setMesh(m.mesh)
        setReady(true)
      }
      if (
        m.action === 'error' &&
        (m.revision === revision.current || m.source !== 'build')
      ) {
        setMessage(m.message)
        if (m.source === 'export') setSaving(false)
      }
      if (m.action === 'export') {
        const url = URL.createObjectURL(
            new Blob([m.bytes], { type: 'model/stl' }),
          ),
          a = document.createElement('a')
        a.href = url
        a.download = m.name
        a.click()
        setTimeout(() => URL.revokeObjectURL(url), 2000)
        setSaving(false)
        setMessage('Verified STL downloaded.')
      }
    }
    w.onerror = () => {
      setSaving(false)
      setMessage(
        'Geometry worker could not load. Reload the designer to retry.',
      )
    }
    w.postMessage({ action: 'library' } satisfies Request)
    return () => {
      w.terminate()
      window.removeEventListener('pointerup', endGesture)
      window.removeEventListener('keyup', endGesture)
    }
  }, [endGesture])
  useEffect(() => {
    const id = setTimeout(
      () =>
        worker.current?.postMessage({
          action: 'build',
          revision: revision.current,
          tile,
        } satisfies Request),
      35,
    )
    return () => clearTimeout(id)
  }, [tile])
  const exportStl = () => {
    setSaving(true)
    setMessage('')
    worker.current?.postMessage({
      action: 'export',
      revision: revision.current,
      tile: current.current,
    } satisfies Request)
  }
  return {
    tile,
    commit,
    undo,
    redo,
    endGesture,
    canUndo: !!past.current.length,
    canRedo: !!future.current.length,
    mesh,
    ready,
    library,
    thumbs,
    exportStl,
    saving,
    message,
    setMessage,
  }
}
