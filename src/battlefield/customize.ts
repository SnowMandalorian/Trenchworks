import {parseProject,serializeProject} from '../editor/projectFile'
import {saveBoard,type Board,type Card} from './model'
import {initialTile,type WallStyle} from '../geometry/profile'
import {ironFrontier} from './frontier'
export const styles:readonly WallStyle[]=['Timber revetment','Corrugated iron','Weathered concrete']
export interface ArtSettings {seed:number;wear:number;wallStyle:WallStyle}
// Copy on edit. Cards retain placement/turn, snapshots keep base rotation and asset payloads.
// Never replace an existing catalog item: the same variant may be used again elsewhere.
export function customize(b:Board,target:Card,settings:ArtSettings):Board{
 const i=b.cards.findIndex(c=>c.col===target.col&&c.row===target.row)
 if(i<0)throw Error('Select a placed tile first.')
 const c=b.cards[i],source=b.sources.find(s=>s.key===c.key)!
 if(!Number.isInteger(settings.seed)||settings.seed<0||settings.seed>0xffffffff||!Number.isFinite(settings.wear)||settings.wear<0||settings.wear>1||!styles.includes(settings.wallStyle))throw Error('Enter a whole seed (0–4294967295), wear (0–1), and a listed wall style.')
 const t=source.project.tile
 if(t.seed===settings.seed&&t.wear===settings.wear&&t.wallStyle===settings.wallStyle)return b
 const text=serializeProject({...source.project,tile:{...t,seed:settings.seed,wear:settings.wear,wallStyle:settings.wallStyle}})
 let match=b.sources.find(s=>serializeProject(s.project)===text),sources=b.sources
 if(!match){
  if(sources.length>=64)throw Error('The board already has 64 tile variants. Your original board was not changed.')
  let n=1;while(sources.some(s=>s.key==='variant-'+n))n++
  match={key:'variant-'+n,label:source.label.replace(/ · v\d+$/,'').slice(0,85)+' · v'+n,project:parseProject(text)};sources=[...sources,match]
 }
 const next={sources,cards:b.cards.map((cell,j)=>j===i?{...cell,key:match.key}:cell)}
 saveBoard(next) // enforce board byte limit before replacing any UI state
 return next
}
export function frontierOutskirts():Board{
 const b=ironFrontier()
 b.sources.push({key:'ochre-heath',label:'Ochre heath',project:{tile:{...initialTile,shape:'No Man’s Land',seed:207,wear:.73,props:[]},assets:[]}})
 b.cards.push({col:3,row:0,key:'ochre-heath',turn:0},{col:3,row:1,key:'ochre-heath',turn:1})
 return b
}
