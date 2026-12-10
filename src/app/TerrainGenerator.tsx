import {useState} from 'react'
import {valid,zoneHeight} from '../editor/placement'
import {generateScenicTile,type ScenicPreset,type ScenicRecipe} from '../geometry/terrainGeneration'
import type {Tile} from '../geometry/profile'

/** Patch only aesthetic state. Never replace structural fields with recipe defaults. */
export function sceneryPatch(tile:Tile,recipe:ScenicRecipe):Partial<Tile>|null {
  if(tile.shape!=='Straight')return null
  const generated=generateScenicTile(recipe)
  const next={...tile,props:[] as Tile['props']}
  for(const prop of generated.props){
    const p={...prop,z:zoneHeight(tile,prop.zone)}
    if(tile.boards && p.kind==='boards')continue // do not layer editable boards on the built-in deck
    if(valid(next,p.kind,p))next.props.push(p)
  }
  return {theme:generated.theme,wear:generated.wear,seed:generated.seed,props:next.props}
}

export function TerrainGenerator({tile,change}:{tile:Tile;change:(patch:Partial<Tile>)=>void}){
  const [preset,setPreset]=useState<ScenicPreset>('grimdark-industrial')
  const [seed,setSeed]=useState('55'),[density,setDensity]=useState(50),[wear,setWear]=useState(48)
  const supported=tile.shape==='Straight',n=Number(seed)
  const enabled=supported && seed.trim()!=='' && Number.isSafeInteger(n) && n>=0 && n<=0xffffffff
  const recipe={preset,seed:n,density:density/100,wear:wear/100}
  return <details><summary>Generate terrain</summary>
    <p>Replace this tile’s surface finish and placed props in one undoable edit. Walls, dimensions, sockets and structural features stay as they are.</p>
    {!supported && <p>Select Straight in Tile shape to use this generator. Nothing has been changed.</p>}
    <label>Scenery preset<select value={preset} onChange={e=>setPreset(e.target.value as ScenicPreset)}>
      <option value="grimdark-industrial">Grimdark Industrial</option><option value="forgotten-battlefield">Forgotten Battlefield</option></select></label>
    <label>Generation seed<input type="number" min="0" max="4294967295" step="1" value={seed} onChange={e=>setSeed(e.target.value)}/></label>
    <label>Scenery density ({density}%)<input type="range" min="0" max="100" value={density} onChange={e=>setDensity(Number(e.target.value))}/></label>
    <label>Scenery wear ({wear}%)<input type="range" min="0" max="100" value={wear} onChange={e=>setWear(Number(e.target.value))}/></label>
    <p>Only props that fit are placed. A density of zero removes all placed props.</p>
    <button disabled={!enabled} onClick={()=>{if(enabled){const patch=sceneryPatch(tile,recipe);if(patch)change(patch)}}}>Apply generated scenery</button>
  </details>
}
