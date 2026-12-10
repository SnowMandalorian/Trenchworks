import {initialTile,type Shape,type WallStyle} from '../geometry/profile'
import {serializeProject} from '../editor/projectFile'
import {tileFor,type Board,type Card} from './model'
export function ironFrontier():Board{
 const source=(key:string,label:string,shape:Shape,seed:number,wear:number,wallStyle:WallStyle)=>({key,label,project:{assets:[],tile:{...initialTile,shape,seed,wear,wallStyle,props:[],boards:true}}})
 const sources=[source('arches','Ochre arches','90° Corner',55,.46,'Weathered concrete'),source('gallery','Copper gallery','Straight',84,.72,'Corrugated iron'),source('causeway','Timber causeway','Straight',37,.37,'Timber revetment')]
 return {sources,cards:[{col:0,row:0,key:'arches',turn:2},{col:1,row:0,key:'gallery',turn:0},{col:2,row:0,key:'arches',turn:1},{col:0,row:1,key:'arches',turn:3},{col:1,row:1,key:'causeway',turn:0},{col:2,row:1,key:'arches',turn:0}]}
}
// Group by entire validated project snapshot at effective printed rotation, not its human label.
type Source=Board['sources'][number]
type PrintedTile=ReturnType<typeof tileFor>
const documentFor=(source:Source,tile:PrintedTile)=>serializeProject({...source.project,tile})
// The worker/export caller keeps the original full serialized document and lifetime.
export function inventory(board:Board){return inventoryRows(board,documentFor)}
function inventoryRows(board:Board,resolve:typeof documentFor){
 const groups=new Map<string,{source:Board['sources'][number];c:Card;count:number;id:string;cells:Card[]}>()
 const cache=new Map<string,string>()
 for(const c of [...board.cards].sort((a,b)=>a.row-b.row||a.col-b.col)){
   const source=board.sources.find(s=>s.key===c.key)!,tile=tileFor(board,c),cacheKey=source.key+':'+tile.turn
   let id=cache.get(cacheKey)
   if(id===undefined){id=resolve(source,tile);cache.set(cacheKey,id)}
   const old=groups.get(id)
   if(old){old.count++;old.cells.push(c)}else groups.set(id,{source,c,count:1,id,cells:[c]})
 }
 return [...groups.values()]
}
export function duplicate(b:Board,c:Card):Card|undefined{
 for(let d=1;d<=64;d++){const i=(c.row*8+c.col+d)%64,col=i%8,row=Math.floor(i/8);if(!b.cards.some(n=>n.col===col&&n.row===row)){const copy={...c,col,row};b.cards.push(copy);return copy}}
}

export function printLine(b:Board,g:ReturnType<typeof inventory>[number],file?:string){
 const pos=g.cells.map(c=>'R'+(c.row+1)+'C'+(c.col+1)).join(', ')
 return (file?file+' | ':'')+g.source.label+' | '+tileFor(b,g.c).turn*90+'° | print '+g.count+' | '+pos
}

// UI sources are embedded, copy-on-edit snapshots. Discard this cache on every
// library refresh, including reopening the same keys. Never key by label alone.
export function displayInventory(){
 let sources:Board['sources']|undefined,bytes=0
 const entries=new Map<Source,Map<number,string>>()
 const clear=()=>{sources=undefined;entries.clear();bytes=0}
 return {clear,rows(board:Board){
   if(sources!==board.sources){clear();sources=board.sources}
   return inventoryRows(board,(source,tile)=>{
     const cached=entries.get(source)?.get(tile.turn);if(cached!==undefined)return cached
     const doc=documentFor(source,tile),cost=2*doc.length
     // Bounded logical UTF-16 payload (not a process-heap bound). Oversize IDs are
     // still grouped exactly, just not retained. Each live source has <=4 rotations.
     if(cost<=48*1024*1024){
       if(bytes+cost>48*1024*1024){entries.clear();bytes=0}
       const rotations=entries.get(source)??new Map<number,string>()
       rotations.set(tile.turn,doc);entries.set(source,rotations);bytes+=cost
     }
     return doc
   })
 }}
}
