import { anchors } from '../../editor/placement'
import { initialTile, type Tile } from '../profile'
import { mulberry32 } from '../terrain'
import { generateScenicTile, normalizeScenicRecipe, type ScenicRecipe } from './index'

export type ExtendedScenicRecipe = Omit<ScenicRecipe,'preset'> & {
  preset: ScenicRecipe['preset'] | 'salvage-yard'
}

/** All old recipes use the original generator unmodified. The third preset is an
 * open-ground miniature salvage yard: cargo stacks along one side and a line of
 * marker posts beside a clear lane. Arrangement is authored, not uniform scatter. */
export function generatePresetTile(recipe:Partial<ExtendedScenicRecipe>={}):Tile {
  if(recipe.preset!=='salvage-yard') return generateScenicTile({...recipe,preset:recipe.preset})
  const {seed,wear,density}=normalizeScenicRecipe({seed:recipe.seed,wear:recipe.wear,density:recipe.density})
  const t:Tile={...initialTile,shape:'No Man’s Land',seed,wear,props:[],
    boards:false,step:false,theme:'Mud & earth',wallStyle:'Weathered concrete'}
  const rand=mulberry32(seed),turn=Math.floor(4*rand()),sign=rand()<.5?-1:1
  const offsetX=rand()*8-4,offsetY=rand()*8-4
  const slots=[
    ['crates',-26,-20], ['picket',15,-22], ['crates',-24,8], ['picket',15,1],
    ['crates',-4,25], ['picket',15,24], ['crates',-24,32]
  ] as const
  for(const [i,[kind,u,v]] of slots.slice(0,Math.round(density*slots.length)).entries()){
    let x=sign*u+offsetX+(rand()-.5)*3, y=v+offsetY+(rand()-.5)*3
    for(let j=0;j<turn;j++)[x,y]=[-y,x]
    const q=(turn+(kind==='crates'&&rand()<.35?1:0))%4
    const possible=anchors(t,kind,q)
    let best:typeof possible[number]|undefined, distance=9*9 // refuse distant fallback
    for(const p of possible){const d=(p.x-x)**2+(p.y-y)**2;if(d<distance){best=p;distance=d}}
    if(best)t.props.push({...best,id:'yard-'+seed+'-'+i,kind})
  }
  return t
}
