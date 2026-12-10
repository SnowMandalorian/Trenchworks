import { useEffect, useRef, useState } from 'react'
import { type inspectPrintGeometry, REPORT_TRIANGLE_LIMIT } from '../geometry/diagnostics/printReport'
import { BED_MM } from '../geometry/profile'
import './print-diagnostics.css'
import { PrintPlateFootprint } from './PrintPlateFootprint'

type Good = Extract<ReturnType<typeof inspectPrintGeometry>, {ok:true}>
type State = {kind:'idle'} | {kind:'busy';name:string} | {kind:'error';reason:string} | {kind:'done';name:string;report:Good}
const maxBytes=84+50*REPORT_TRIANGLE_LIMIT

export function PrintDiagnosticsPanel() {
  const [state,setState]=useState<State>({kind:'idle'})
  const job=useRef<Worker|null>(null)
  function stop() { job.current?.terminate(); job.current=null }
  useEffect(()=>()=>{job.current?.terminate();job.current=null},[])
  function inspect(file:File) {
    stop()
    if(file.size<84||file.size>maxBytes) {
      setState({kind:'error',reason:'Choose a binary STL between 84 bytes and '+maxBytes.toLocaleString()+' bytes.'}); return
    }
    try {
      const worker=new Worker(new URL('../workers/printDiagnostics.worker.ts', import.meta.url),{type:'module'})
      job.current=worker
      setState({kind:'busy',name:file.name})
      function error(reason:string){if(job.current===worker){stop();setState({kind:'error',reason})}}
      worker.onerror=(e)=>{e.preventDefault();error('The inspection worker stopped. You can choose the file again.')}
      worker.onmessageerror=()=>error('Could not read the inspection result.')
      worker.onmessage=({data}:MessageEvent<ReturnType<typeof inspectPrintGeometry>>)=>{
        if(job.current!==worker)return
        if(!data.ok){error(data.reason);return}
        stop();setState({kind:'done',name:file.name,report:data})
      }
      worker.postMessage(file)
    } catch {stop();setState({kind:'error',reason:'Unable to start local inspection.'})}
  }
  const r=state.kind==='done'?state.report:null
  return <section className="tw-print-diagnostics" aria-label="Print diagnostics">
    <h2>Inspect an STL</h2><p>Choose an exported binary STL. Inspection stays on this device and does not change the file.</p>
    <label>STL to inspect <input type="file" accept=".stl" onChange={e=>{const f=e.currentTarget.files?.[0];e.currentTarget.value='';if(f)inspect(f)}} /></label>
    <p role="status">{state.kind==='busy'?'Inspecting '+state.name+'…':state.kind==='done'?'Analysis completed: '+state.name:state.kind==='idle'?'Ready for a local file.':''}</p>
    {state.kind==='busy'&&<button type="button" onClick={()=>{stop();setState({kind:'idle'})}}>Cancel inspection</button>}
    {state.kind==='error'&&<p role="alert">{state.reason} Geometric volume: unknown.</p>}
    {r&&<>
      <h3>Model measurements</h3>
      <dl><dt>Size (X × Y × Z)</dt><dd>{r.bounds.sizeMm.map(x=>Number(x.toFixed(3))).join(' × ')} mm</dd>
      <dt>Geometric volume (estimate)</dt>
      <dd>{r.modeledVolume.kind==='estimate'
        ? <>{r.modeledVolume.cubicMillimeters.toLocaleString(undefined,{maximumSignificantDigits:6})} mm³. {r.modeledVolume.assumption}</>
        : <>Unknown. {r.modeledVolume.reason}</>}</dd>
      <dt>Faces</dt><dd>{r.triangleCount.toLocaleString()}</dd>
      <dt>Edge-connected components</dt><dd>{r.edgeConnectedComponents}</dd></dl>
      <p>{r.units} Compared by span only to the {BED_MM} mm cube used as the reference volume, not a configured printer profile.</p>
      <PrintPlateFootprint sizeMm={r.bounds.sizeMm}/>
      <h3>Geometry flags (fixed reference volume)</h3>
      <ul>{[
        !r.fitsBedSpans&&'Exceeds the reference volume in this orientation.',
        r.belowBed&&'Vertices below Z=0.', r.openEdges>0&&r.openEdges+' open edges.',
        r.nonManifoldEdges>0&&r.nonManifoldEdges+' non-manifold edges.',
        r.inconsistentPairs>0&&r.inconsistentPairs+' edge pairs with inconsistent winding.',
        r.steepDownwardFaces>0&&r.steepDownwardFaces+' steep downward faces above Z=0 (winding-based).',
        r.edgeConnectedComponents>1&&'Multiple components: check that the separate parts are intentional.',
      ].filter(Boolean).map(flag=><li key={String(flag)}>{flag}</li>)}</ul>
      <p>{!r.belowBed&&r.fitsBedSpans&&!r.openEdges&&!r.nonManifoldEdges&&!r.inconsistentPairs&&!r.steepDownwardFaces&&r.edgeConnectedComponents===1?'No flags in the checks above. ':''}{r.limitations}</p>
      <p><strong>Physical fit:</strong> {r.physicalFit}</p>
    </>}
  </section>
}
