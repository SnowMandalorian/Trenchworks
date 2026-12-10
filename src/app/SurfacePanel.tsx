import {TerrainGenerator} from './TerrainGenerator'
import {Dices,Mountain} from 'lucide-react'
import {type Tile,type Theme,type WallStyle,type NozzleProfile} from '../geometry/profile'
export function SurfacePanel({tile,change,end}:{tile:Tile;change:(p:Partial<Tile>,slider?:boolean)=>void;end:()=>void}){
 return <section className="ins-section surface-panel"><h3>Surface & print <Mountain/></h3>
 <label>Surface theme<select value={tile.theme??'Shell-cratered earth'} onChange={e=>change({theme:e.target.value as Theme})}><option>Mud &amp; earth</option><option>Shell-cratered earth</option></select></label>
 <label>Wall style<select disabled={tile.shape==='No Man’s Land'} value={tile.wallStyle??'Timber revetment'} onChange={e=>change({wallStyle:e.target.value as WallStyle})}><option>Timber revetment</option><option>Corrugated iron</option><option>Weathered concrete</option></select></label>
 <div className="seed-row"><span>Terrain seed <code>{tile.seed??42}</code></span><button aria-label="Reroll terrain seed" title="Reroll terrain seed" onClick={()=>change({seed:crypto.getRandomValues(new Uint32Array(1))[0]})}><Dices size={16}/></button></div>
 <label className="slider"><span>Wear / damage<output>{Math.round((tile.wear??.55)*100)}%</output></span><input aria-label="Wear / damage" type="range" min="0" max="100" value={Math.round((tile.wear??.55)*100)} onChange={e=>change({wear:Number(e.target.value)/100},true)} onBlur={end}/><span className="ticks"><small>Clean</small><small>Ruined</small></span></label>
 <label>Nozzle profile<select value={tile.nozzle??'0.4mm'} onChange={e=>change({nozzle:e.target.value as NozzleProfile})}><option value="0.4mm">0.4 mm</option><option value="0.2mm">0.2 mm</option></select></label>
 <TerrainGenerator tile={tile} change={change}/></section>
}
