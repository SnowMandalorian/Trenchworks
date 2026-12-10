import {useRef,useState} from 'react'
import {Upload,X} from 'lucide-react'
import {zoneLabels,type Zone} from '../geometry/profile'
import type {ImportSettings} from '../geometry/importProp'
import reelUrl from '../../examples/scenic-props/cable-reel.stl?url&inline'
import cairnUrl from '../../examples/scenic-props/survey-cairn.stl?url&inline'
const scenery = [
 {name:'Cable reel', url:reelUrl, mm:14},
 {name:'Survey cairn', url:cairnUrl, mm:16},
]
export function ImportPanel({busy,submit}:{busy:boolean;submit:(file:File,settings:ImportSettings)=>Promise<void>}){
 const input=useRef<HTMLInputElement>(null),[file,setFile]=useState<File|null>(null),[zone,setZone]=useState<Zone>('BERM_TOP'),[size,setSize]=useState('24'),[face,setFace]=useState<ImportSettings['face']>('-Z'),[error,setError]=useState('')
 const [loading,setLoading]=useState(false)
 const locked=busy||loading
 async function chooseSample(sample:typeof scenery[number]) {
   setLoading(true);setError('')
   try {
     const response=await fetch(sample.url)
     if(!response.ok)throw Error('sample unavailable')
     const data=await response.arrayBuffer()
     if(data.byteLength<84||new DataView(data).getUint32(80,true)*50+84!==data.byteLength)throw Error('invalid sample')
     setFile(new File([data],sample.name+'.stl',{type:'application/octet-stream'}))
     setSize(String(sample.mm));setFace('-Z');setZone('BERM_TOP')
   } catch {setError('Could not open this sample. Choose it again or import your own file.')}
   finally {setLoading(false)}
 }
 return <div className="import-panel"><input hidden ref={input} type="file" aria-label="Prop mesh file" accept=".stl,.glb" onChange={e=>{const f=e.target.files?.[0];setFile(f??null);setError('');e.target.value=''}}/>
 <button className="rotate-tile" disabled={locked} onClick={()=>input.current?.click()}><Upload size={14}/>{busy?'Checking mesh…':'Import prop'}</button>
 <fieldset disabled={locked} style={{border:0,padding:0,margin:0}}><legend>Try a scenic prop</legend>
 {scenery.map(sample=><button type="button" className="rotate-tile" key={sample.name} onClick={()=>void chooseSample(sample)}>{sample.name} · {sample.mm} mm</button>)}</fieldset>
 {loading&&<small role="status">Opening sample…</small>}
 {error&&<p role="alert">{error}</p>}
 {file&&<form onSubmit={e=>{e.preventDefault();if(file.size>24*1024*1024){setError('Choose a file under 24 MB.');return}submit(file,{name:file.name,zone,sizeMm:Number(size),face});setFile(null)}}>
 <fieldset disabled={locked} style={{border:0,padding:0,margin:0}}><div className="import-file"><strong>{file.name}</strong><button type="button" aria-label="Cancel import" onClick={()=>setFile(null)}><X size={14}/></button></div>
 <label>Snap surface<select value={zone} onChange={e=>setZone(e.target.value as Zone)}>{Object.entries(zoneLabels).map(([key,text])=><option key={key} value={key}>{text}</option>)}</select></label>
 <label>Longest dimension (mm)<input type="number" step="any" min=".1" max="256" required value={size} onChange={e=>setSize(e.target.value)}/></label>
 <label>Mounting face<select value={face} onChange={e=>setFace(e.target.value as ImportSettings['face'])}>{['-Z','+Z','-X','+X','-Y','+Y'].map(x=><option key={x}>{x}</option>)}</select></label>
 <small>Face axes use Z-up print coordinates.</small>
 <button className="export" type="submit">Add to library</button></fieldset></form>}</div>
}