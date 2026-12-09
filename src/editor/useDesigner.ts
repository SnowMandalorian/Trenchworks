import { useCallback, useEffect, useRef, useState } from 'react'
import type {ImportSettings} from '../geometry/importProp'
import { LIBRARY,initialTile, type Kind, type Tile } from '../geometry/profile'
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
  const [importing,setImporting]=useState(false)
  const worker = useRef<Worker | null>(null)
  const pending=useRef<Extract<Request,{action:'build'}>|null>(null),busy=useRef(false)
  const pump=useCallback(()=>{
    if(busy.current||!worker.current||!pending.current)return
    const job=pending.current;pending.current=null
    if(job.revision!==revision.current)return
    busy.current=true;worker.current.postMessage(job)
  },[])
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
      if(m.action==='build'||(m.action==='error'&&m.source==='build')){busy.current=false;pump()}
      if(m.action==='import'){
        LIBRARY[m.kind]=m.def;setImporting(false);setMessage(m.def.label+' added to the parts library.')
        setLibrary(old=>({...old,[m.kind]:m.item}) as Record<Kind,MeshData>)
        try{const thumbs=makeThumbnails({[m.kind]:m.item} as Record<Kind,MeshData>);setThumbs(old=>({...old,...thumbs}))}catch{}
      }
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
        setReady(!m.draft)
      }
      if (
        m.action === 'error' &&
        (m.revision === revision.current || m.source !== 'build')
      ) {
        setMessage(m.message)
        if (m.source === 'export') setSaving(false)
        if(m.source==='import')setImporting(false)
      }
      if (m.action === 'export') {
        const url = URL.createObjectURL(
            new Blob([m.bytes], { type: m.hybrid?'application/zip':'model/stl' }),
          ),
          a = document.createElement('a')
        a.href = url
        a.download = m.name
        a.click()
        setTimeout(() => URL.revokeObjectURL(url), 2000)
        setSaving(false)
        setMessage(m.hybrid?'Hybrid base and prop plate downloaded.':'Verified STL downloaded.')
      }
    }
    w.onerror = () => {
      busy.current=false;setImporting(false)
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
    const rev=revision.current
    function queue(draft:boolean){pending.current={action:'build',revision:rev,tile,draft};pump()}
    const timer=setTimeout(()=>queue(false),gesture.current?240:20)
    const draftTimer=gesture.current?setTimeout(()=>queue(true),35):undefined
    return ()=>{clearTimeout(timer);clearTimeout(draftTimer)}
  },[tile,pump])
  const importFile=async(file:File,settings:ImportSettings)=>{
    setImporting(true);setMessage('')
    try{const data=await file.arrayBuffer();worker.current!.postMessage({action:'import',data,settings} satisfies Request,[data])}
    catch(err){setImporting(false);setMessage(String(err))}
  }
  const exportStl = (hybrid=false) => {
    setSaving(true)
    setMessage('')
    worker.current?.postMessage({
      action: 'export', hybrid,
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
    saving,importing,importFile,
    message,
    setMessage,
  }
}
