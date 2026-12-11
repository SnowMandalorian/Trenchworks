import { anchors } from '../../editor/placement'
import { initialTile, type BuiltinKind, type Tile } from '../profile'
import { mulberry32 } from '../terrain'

export type ScenicPreset = 'grimdark-industrial' | 'forgotten-battlefield'
export interface ScenicRecipe {
  seed: number
  wear: number
  density: number
  preset: ScenicPreset
}
const clamp = (value:number,lo:number,hi:number,fallback:number) =>
  Number.isFinite(value) ? Math.max(lo,Math.min(hi,value)) : fallback
export function normalizeScenicRecipe(input:Partial<ScenicRecipe>={}):ScenicRecipe {
  return {
    seed:Math.trunc(clamp(input.seed??55,0,0xffffffff,55)),
    wear:clamp(input.wear??.48,0,1,.48),
    density:clamp(input.density??.5,0,1,.5),
    preset:input.preset==='forgotten-battlefield'?'forgotten-battlefield':'grimdark-industrial'
  }
}
/** Generate an editable base tile, never a substitute scene or second STL format. */
export function generateScenicTile(input: Partial<ScenicRecipe> = {}):Tile {
  const recipe=normalizeScenicRecipe(input), industrial=recipe.preset==='grimdark-industrial'
  const random=mulberry32(recipe.seed),tile:Tile={...initialTile, props:[],
    shape:'Straight',boards:false,step:false,turn:0,seed:recipe.seed,wear:recipe.wear,
    wallStyle:industrial?'Corrugated iron':'Weathered concrete',theme:industrial?'Mud & earth':'Shell-cratered earth'}
  const palette:readonly BuiltinKind[]=industrial?['crates','boards','crates','boards','picket']:['sandbags','picket','crates','sandbags','picket']
  const count=Math.round(6*recipe.density)
  for(let i=0;i<count;i++){
    const kind=palette[i%palette.length],q=Math.floor(random()*4)
    let choices=anchors(tile,kind,q)
    if(!choices.length)choices=anchors(tile,kind,(q+1)%4)
    if(!choices.length)continue
    const position=choices[Math.floor(random()*choices.length)]
    tile.props.push({...position,kind,id:'scenic-'+recipe.seed+'-'+i})
  }
  return tile
}
