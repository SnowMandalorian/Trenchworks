import type {Board} from './model'
type Result={seq:number;lines?:string[];error?:boolean}
type Status='pending'|'ready'|'unavailable'
// Two minutes per submitted display job: intentionally generous for large local libraries.
// Not a real-time guarantee: background tabs can delay timer callbacks. No automatic retries.
export const inventoryJobTimeoutMs=120_000
const deadline=(callback:()=>void)=>{const id=setTimeout(callback,inventoryJobTimeoutMs);return ()=>clearTimeout(id)}
/** One current library, one active job, one coalesced trailing request. No geometry state. */
export function inventoryDisplay(show:(status:Status,lines:string[])=>void,
 start=()=>new Worker(new URL('./inventoryDisplay.worker.ts',import.meta.url),{type:'module'}),arm=deadline){
 let worker:Worker|undefined,sources:Board['sources']|undefined,sent=false,seq=0,key:string|undefined
 let active:number|undefined,disarm:(()=>void)|undefined,unavailable=false
 let latest:{seq:number;cards:Board['cards']}|undefined
 function finish(){disarm?.();disarm=undefined;active=undefined}
 function retire(){finish();const old=worker;worker=undefined;old?.terminate();sent=false;latest=undefined;seq++}
 function clear(){retire();sources=undefined;key=undefined;unavailable=false}
 function fail(){retire();unavailable=true;show('unavailable',[])}
 function pump(){
   if(!latest||active!==undefined)return
   try{
     if(!worker){
       const w=start();worker=w
       const onFailure=()=>{if(w===worker)fail()}
       w.onerror=onFailure;w.addEventListener('messageerror',onFailure)
       w.onmessage=({data}:{data:Result})=>{
         if(w!==worker||active===undefined||data?.seq!==active)return
         finish()
         if(data.seq===seq){
           if(data.error||!Array.isArray(data.lines)){fail();return}
           show('ready',data.lines)
         }
         pump()
       }
     }
     const job=latest,w=worker;latest=undefined;active=job.seq
     // Cover only this exact job; subsequent user edits do not postpone its deadline.
     disarm=arm(()=>{if(w===worker&&active===job.seq)fail()})
     w.postMessage(sent?job:{...job,sources});sent=true
   }catch{fail()}
 }
 function update(b:Board){
   if(b.sources!==sources){clear();sources=b.sources}
   const signature=JSON.stringify(b.cards)
   if(signature===key)return
   key=signature;seq++
   if(!b.cards.length){retire();unavailable=false;show('ready',[]);return}
   if(unavailable)return // explicitly retry; redraws and clicks must not spawn repeated workers
   latest={seq,cards:b.cards.map(c=>({...c}))};show('pending',[]);pump()
 }
 return {clear,update,retry(b:Board){if(unavailable&&b.sources===sources){unavailable=false;key=undefined;update(b)}}}
}
