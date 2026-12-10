import {layout} from '../editor/placement'
import {parseProject,serializeProject,type TileProject} from '../editor/projectFile'
import {FLOOR_MM,type Tile} from '../geometry/profile'
export type Side='N'|'E'|'S'|'W'
const sides:Side[]=['N','E','S','W']
export interface Card {col:number;row:number;key:string;turn:number}
export interface Source {key:string;label:string;project:TileProject}
export interface Board {sources:Source[];cards:Card[]}
export const gridSize=8
export const emptyBoard=():Board=>({sources:[],cards:[]})
// Row increases south on screen. Positive Z rotation in the printable model is CCW.
export function edgeSignature(tile:Tile,side:Side){
  const local=sides[(sides.indexOf(side)+tile.turn)%4], h=tile.size/2
  const spans=layout(tile).floor.flatMap(r=>{
    if(local==='N'&&r.y1===h||local==='S'&&r.y0===-h)return [[r.x0,r.x1]]
    if(local==='E'&&r.x1===h||local==='W'&&r.x0===-h)return [[r.y0,r.y1]]
    return []
  })
  // Return intervals in world tangential order: X for N/S; Y for E/W.
  const sign=(['N','S'].includes(local)?[1,1,-1,-1]:[1,-1,-1,1])[tile.turn]
  const openings=spans.map(([a,b])=>sign>0?[a,b]:[-b,-a]).sort((a,b)=>a[0]-b[0])
  return {size:tile.size,openings,rim:FLOOR_MM+tile.height,sockets:tile.sockets}
}
export function tileFor(b:Board,c:Card):Tile{
  const src=b.sources.find(s=>s.key===c.key)
  if(!src)throw Error('Unknown tile source')
  return {...src.project.tile,turn:(src.project.tile.turn+c.turn)%4}
}
export function inspectSeams(b:Board){
  let checked=0
  const result:{a:Card;b:Card;side:Side;reason:string}[]=[]
  for(const a of b.cards)for(const side of ['E','S'] as const){
    const n=b.cards.find(c=>c.col===a.col+Number(side==='E')&&c.row===a.row+Number(side==='S'))
    if(!n)continue
    checked++
    const x=edgeSignature(tileFor(b,a),side),y=edgeSignature(tileFor(b,n),side==='E'?'W':'N')
    for(const [bad,reason] of [[x.size!==y.size,'Tile sizes differ'],[JSON.stringify(x.openings)!==JSON.stringify(y.openings),'Channel edges do not line up'],[x.rim!==y.rim,'Rim heights differ'],[x.sockets!==y.sockets,'Only one edge has magnet sockets (advisory)']] as const)if(bad)result.push({a,b:n,side,reason})
  }
  return {checked,issues:result}
}
export function diagnose(b:Board){return inspectSeams(b).issues}
export function seamReport(b:Board):string{
  const {checked,issues}=inspectSeams(b)
  if(!checked)return '0 seams compared. Place two tiles next to each other to check their shared edge.'
  const summary=checked+' '+(checked===1?'seam':'seams')+' compared.'
  return summary+' '+(issues.length?issues.map(d=>`(${d.a.col+1},${d.a.row+1}) ${d.side}: ${d.reason}.`).join(' '):'No digital edge mismatches found.')
}
const fail=():never=>{throw Error('Invalid battlefield board')}
const integer=(x:unknown,min:number,max:number):x is number=>typeof x==='number'&&Number.isInteger(x)&&x>=min&&x<=max
export const maxBytes=40*1024*1024
function sizeCheck(text:string){if(text.length>maxBytes||new TextEncoder().encode(text).length>maxBytes)throw Error('Board exceeds 40 MiB')}
export function loadBoard(text:string):Board{
  sizeCheck(text);const v=JSON.parse(text)
  if(!v||v.format!=='TrenchworksBoard'||![0,1].includes(v.version)||!Array.isArray(v.sources)||v.sources.length>64||!Array.isArray(v.cards)||v.cards.length>64)fail()
  const ids=new Set<string>(),cells=new Set<string>()
  const sources:Source[]=v.sources.map((s:Source&{document:string})=>{
    if(!s||typeof s.key!=='string'||!/^[A-Za-z0-9_-]{1,80}$/.test(s.key)||ids.has(s.key)||typeof s.label!=='string'||!s.label.trim()||s.label.length>100||typeof s.document!=='string')fail()
    ids.add(s.key);return {key:s.key,label:s.label,project:parseProject(s.document)}
  })
  const cards:Card[]=v.cards.map((c:Card)=>{
    if(!c||!ids.has(c.key)||!integer(c.col,0,7)||!integer(c.row,0,7)||cells.has(c.col+','+c.row))fail()
    // Experimental v0 stored unrotated cards without an independent turn.
    const turn=c.turn===undefined&&v.version===0?0:c.turn
    if(!integer(turn,0,3))fail()
    cells.add(c.col+','+c.row);return {col:c.col,row:c.row,key:c.key,turn}
  })
  return {sources,cards}
}
export function saveBoard(board:Board){
  const text=JSON.stringify({format:'TrenchworksBoard',version:1,sources:board.sources.map(s=>({key:s.key,label:s.label,document:serializeProject(s.project)})),cards:board.cards})
  sizeCheck(text);return text
}
