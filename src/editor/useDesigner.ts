import { useCallback, useEffect, useRef, useState } from 'react'
import type {ImportSettings} from '../geometry/importProp'
import { LIBRARY,initialTile, type Kind, type Tile } from '../geometry/profile'
import type { MeshData } from '../geometry/buildTile'
import type { Reply, Request } from '../workers/protocol'
import { makeThumbnails } from '../viewport/rendering'
import {MAX_PROJECT_BYTES, serializeProject, type ProjectAsset} from './projectFile'
function download(blob: Blob, name: string) {
  const url=URL.createObjectURL(blob)
  try { const a=document.createElement('a'); a.href=url; a.download=name; a.click() }
  finally {setTimeout(()=>URL.revokeObjectURL(url),2000)}
}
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
  const [opening,setOpening]=useState(false), [session,setSession]=useState(0)
  const projectJob=useRef<{requestId:number;revision:number}|null>(null), sequence=useRef(0)
  const restoredTile=useRef<Tile|null>(null), assets=useRef(new Map<Kind, ProjectAsset>())
  const builtinLibrary=useRef<Record<Kind,MeshData>|null>(null)
  const exportJob=useRef<{revision:number;hybrid:boolean}|null>(null)
  const operation=useRef<'import'|'export'|null>(null)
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
      if (projectJob.current) return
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
    if (projectJob.current) return
    const t = past.current.pop()
    if (t) {
      future.current.push(current.current)
      gesture.current = false
      publish(t)
    }
  }, [publish])
  const redo = useCallback(() => {
    if (projectJob.current) return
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
      if (m.action==='restore'||(m.action==='error'&&m.source==='restore')) {
        const job=projectJob.current
        if (!job || m.requestId!==job.requestId || m.revision!==job.revision) return
        projectJob.current=null; setOpening(false)
        if(m.action==='error'){setMessage('Could not open project. '+m.message+' Your current project was kept.'); return}
        const items={...builtinLibrary.current} as Record<Kind,MeshData>
        for(const k of assets.current.keys()) delete LIBRARY[k]
        assets.current.clear()
        for(const a of m.assets){LIBRARY[a.kind]=a.def; items[a.kind]=a.item; assets.current.set(a.kind,a)}
        past.current=[]; future.current=[]; gesture.current=false; pending.current=null
        restoredTile.current=current.current=m.tile; revision.current=m.revision
        setTile(m.tile); setMesh(m.mesh); setLibrary(items); setReady(true)
        try{setThumbs(makeThumbnails(items))}catch{setThumbs({})}
        setSession(n=>n+1); setMessage('Project opened. You can keep editing.'); return
      }
      if(m.action==='build'||(m.action==='error'&&m.source==='build')){busy.current=false;pump()}
      if(m.action==='import'){
        assets.current.set(m.kind,{kind:m.kind as ProjectAsset['kind'],def:m.def,item:m.item})
        operation.current=null; LIBRARY[m.kind]=m.def;setImporting(false);setMessage(m.def.label+' added to the parts library.')
        setLibrary(old=>({...old,[m.kind]:m.item}) as Record<Kind,MeshData>)
        try{const thumbs=makeThumbnails({[m.kind]:m.item} as Record<Kind,MeshData>);setThumbs(old=>({...old,...thumbs}))}catch{}
      }
      if (m.action === 'library') {
        builtinLibrary.current=m.items; setLibrary(m.items)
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
        if(m.source==='export'){
          if(exportJob.current?.revision!==m.revision)return
          exportJob.current=null
        }
        setMessage(m.source==='export' && m.revision!==revision.current
          ? 'Earlier version: '+m.message : m.message)
        if (m.source === 'export'||m.source === 'import') operation.current=null
        if (m.source === 'export') setSaving(false)
        if(m.source==='import')setImporting(false)
      }
      if (m.action === 'export') {
        const job=exportJob.current
        if(!job||m.revision!==job.revision||m.hybrid!==job.hybrid)return
        exportJob.current=null;operation.current=null;setSaving(false)
        try{
          download(new Blob([m.bytes],{type:m.hybrid?'application/zip':'model/stl'}),m.name)
          setMessage(m.revision!==revision.current
            ? 'Download started for an earlier version. Current edits haven’t been checked.'
            : (m.hybrid?'Hybrid ZIP: base and parts plate passed geometry checks.':'Fused STL: one closed shell passed geometry checks.')+' Download started.')
        }catch{setMessage('Could not start the download. Try exporting again.')}
      }
    }
    w.onerror = () => {
      projectJob.current=null;exportJob.current=null;operation.current=null;setOpening(false);busy.current=false;setImporting(false)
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
    if(restoredTile.current === tile){restoredTile.current=null; return}
    const rev=revision.current
    function queue(draft:boolean){if(rev!==revision.current)return;pending.current={action:'build',revision:rev,tile,draft};pump()}
    const timer=setTimeout(()=>queue(false),gesture.current?240:20)
    const draftTimer=gesture.current?setTimeout(()=>queue(true),35):undefined
    return ()=>{clearTimeout(timer);clearTimeout(draftTimer)}
  },[tile,pump])
  const importFile=async(file:File,settings:ImportSettings)=>{
    if(operation.current||projectJob.current)return
    operation.current='import';setImporting(true);setMessage('')
    try{const data=await file.arrayBuffer();worker.current!.postMessage({action:'import',data,settings} satisfies Request,[data])}
    catch(err){operation.current=null;setImporting(false);setMessage(String(err))}
  }
  const exportStl = (hybrid=false) => {
    if(operation.current||projectJob.current||!ready)return
    exportJob.current={revision:revision.current,hybrid}
    operation.current='export';setSaving(true)
    setMessage(hybrid?'Checking hybrid export…':'Checking fused export…')
    worker.current?.postMessage({
      action: 'export', hybrid,
      revision: revision.current,
      tile: current.current,
    } satisfies Request)
  }
  function saveProject(){
    if(operation.current||projectJob.current||!ready||!builtinLibrary.current)return
    try{
      // Never serialize just the placed subset. Missing unplaced assets are not a valid save.
      for(const k of Object.keys(LIBRARY) as Kind[]) if(k.startsWith('import-')&&!assets.current.has(k))
        throw Error('An imported mesh is missing. Re-import it before saving.')
      const text=serializeProject({tile:current.current,assets:[...assets.current.values()]})
      download(new Blob([text],{type:'application/json'}),'Trenchworks.trenchworks.json')
      setMessage('Editable project downloaded, including all imported parts.')
    }catch(err){setMessage('Could not save project. '+(err instanceof Error?err.message:String(err)))}
  }
  async function openProject(file:File){
    if(projectJob.current||operation.current||!builtinLibrary.current||!worker.current)return
    if(file.size>MAX_PROJECT_BYTES){setMessage('Choose a project no larger than 32 MiB. Your current project was kept.');return}
    if(!window.confirm('Replace the current tile and its parts library? Save your current project first if you want to keep it.'))return
    const job={requestId:++sequence.current,revision:revision.current+1}
    projectJob.current=job; setOpening(true); setMessage('Checking project and imported parts…')
    try{
      const text=await file.text()
      if(projectJob.current!==job)return
      worker.current!.postMessage({action:'restore',...job,text} satisfies Request)
    }catch(err){
      if(projectJob.current!==job)return
      projectJob.current=null;setOpening(false);setMessage('Could not read project. '+String(err)+' Your current project was kept.')
    }
  }
  return {
    saveProject,openProject,opening,session,isOpening:()=>projectJob.current!==null,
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
