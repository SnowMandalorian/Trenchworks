// Text display only. No geometry worker state, renderer, or export payload.
import {displayInventory,printLine} from './frontier'
import type {Board} from './model'
let sources:Board['sources']=[];const display=displayInventory()
self.onmessage=({data}:{data:{seq:number;sources?:Board['sources'];cards:Board['cards']}})=>{
 try{
   if(data.sources){sources=data.sources;display.clear()}
   const b={sources,cards:data.cards}
   self.postMessage({seq:data.seq,lines:display.rows(b).map(g=>printLine(b,g))})
 }catch{self.postMessage({seq:data.seq,error:true})}
}
