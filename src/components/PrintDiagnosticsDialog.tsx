import { useId, useRef, useState } from 'react'
import { PrintDiagnosticsPanel } from './PrintDiagnosticsPanel'

/** A fresh inspection session on each open. Closing unmounts and terminates its worker. */
export function PrintDiagnosticsDialog() {
  const ref=useRef<HTMLDialogElement>(null), trigger=useRef<HTMLButtonElement>(null)
  const title=useId(), [session,setSession]=useState<number|null>(null), serial=useRef(0)
  return <section className="ins-section">
    <h3>Print preparation</h3>
    <button type="button" ref={trigger} className="rotate-tile" aria-haspopup="dialog"
      onClick={()=>{if(ref.current&&!ref.current.open){ref.current.showModal();setSession(++serial.current)}}}>
      Inspect an exported STL
    </button>
    <dialog ref={ref} aria-labelledby={title}
      style={{width:'min(36rem, calc(100vw - 2rem))',maxHeight:'85dvh',overflow:'auto',boxSizing:'border-box',
        padding:'1rem',color:'CanvasText',background:'Canvas',border:'1px solid GrayText',borderRadius:'.6rem'}}
      onKeyDown={e=>e.stopPropagation()} onClose={e=>{
        // Native close is queued: an earlier opening may already have been replaced.
        if(e.currentTarget.open)return
        setSession(null);trigger.current?.focus()
      }}>
      <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:'.5rem'}}>
        <h2 id={title}>Print diagnostics</h2><button type="button" onClick={()=>ref.current?.close()}>Close</button>
      </div>
      {session!==null&&<PrintDiagnosticsPanel key={session}/>}
    </dialog>
  </section>
}
