import { BoxGeometry, CylinderGeometry, SphereGeometry, type BufferGeometry } from 'three'
import type { ShelfAsset } from './storage'
import {referenceInfo, roundBase, type Reference} from './referenceData'
export {isReference} from './referenceData'

// Components are graphic proportions, not measurements. Only the envelope and
// footprint carry dimensions. Never serialize this triangle soup as an STL.
function silhouette(r:Reference) {
  const xyz:number[]=[]
  const W=r.width, L=r.length, H=r.height
  function put(g:BufferGeometry,x:number,y:number,z:number) {
    g.translate(x,y,z)
    const p=g.getAttribute('position')
    for(let i=0;i<(g.index?.count??p.count);i++){
      const j=g.index?.getX(i)??i
      // Face the stock camera without changing triangle winding.
      xyz.push(-p.getX(j)*W,-p.getY(j)*L,p.getZ(j)*H)
    }
    g.dispose()
  }
  const box=(x:number,y:number,z:number,w:number,l:number,h:number)=>
    put(new BoxGeometry(w,l,h),x,y,z+h/2)
  const oval=(x:number,y:number,z:number,w:number,l:number,h:number)=>
    put(new SphereGeometry(.5,12,8).scale(w,l,h),x,y,z+h/2)
  const disc=(z:number,w:number,h:number,top=w)=>
    put(new CylinderGeometry(top/2,w/2,h,48).rotateX(Math.PI/2),0,0,z+h/2)
  const sides=[-1,1]
  if(roundBase(r)){
    const walker=r.shape==='walker'||r.shape==='dread'
    const deck=walker||r.shape==='team' ? .035:(W===25?3.5:4)/H
    disc(0,1,deck*.23)
    disc(deck*.23,1,deck*.77,.94)
    if(r.shape==='team'){
      for(const s of sides){
        const x=s*.23
        box(x,0,deck,.16,.24,.29)
        oval(x,0,.24,.20,.22,.39)
        oval(x,0,.59,.19,.19,38/48-.59)
      }
      box(0,.10,.07,.18,.19,.48)
      box(-.24,-.10,.42,.016,.016,.58)
    }else if(walker){
      const slim=r.shape==='walker'
      for(const s of sides){
        const a=s*(slim ? .15:.20)
        box(a,0,deck,.15,.26,.06)
        box(a,.04,.09,slim ? .066:.15,.12,.28)
        oval(a,.04,.31,.16,.18,.15)
        box(a,-.03,.38,.11,.20,.23)
        if(!slim)box(.373*s,0,.48,.185,.32,.35)
      }
      box(0,0,.50,slim ? .31:.54,.36,.38)
      box(0,.17,.62,.23,.08,.19)
      box(0,-.04,.86,slim ? .265:.30,.20,.14)
    }else{
      const light=r.shape==='human', heavy=r.shape==='heavy'
      const w=light ? .30:heavy ? .46:.40
      for(const s of sides){
        const x=w*.32*s, y=s*.055
        box(x,y+.037,deck,w*.46,.222,.037)
        oval(x,y+.038,deck+.012,w*.49,.233,.099)
        oval(x,y,deck+.035,w*.49,.16,.28)
        oval(x,y*.7,.34,w*.53,.17,.26)
        oval(x,y+.07,.316,w*.38,.082,.098)
        oval(.54*w*s,.012,.53,w*.42,.155,.20)
        oval(.5*w*s,.097,.465,w*.39,.144,.15)
        oval(.47*w*s,.13,.442,w*.31,.104,.096)
        oval(.5*w*s,.005,.678,w*.61,.245,.18)
        if(!light){
          oval(.50*w*s,.004,.676,w*.64,.253,.068)
          oval(.31*w*s,-.162,.729,.135,.138,.155)
        }else{
          box(.29*w*s,.132,.495,.077,.054,.076)
        }
      }
      oval(0,0,.46,w,.245,.36)
      box(0,0,.51,w*.85,.255,.055)
      if(!light){
        box(0,-.146,.59,w*.70,.157,heavy ? .37:.25)
        oval(0,.093,.64,w*.87,.145,.17)
      }else if(r.hash==='reference:cadian'){
        box(0,-.144,.56,.205,.098,.19)
        oval(0,-.144,.72,.24,.11,.077)
      }
      oval(0,.028,.79,.229,.235,.21)
      if(light){
        oval(0,.038,.877,.263,.267,.123)
        oval(0,.076,.881,.27,.26,.035)
      }else{
        box(0,.127,.889,.18,.054,.023)
        box(0,.132,.825,.113,.071,.063)
      }
    }
  } else {
    const tank=r.shape==='tank'
    const pods=r.hash==='reference:land'
    const body=pods?100/W:1
    for(const s of sides){
      const x=.41*s*body
      box(x,0,0,.18*body,.94,.43)
      box(x,0,.1,.17*body,1,.25)
      for(let i=-4;i<=4;i++)box(x,.102*i,.42,.18*body,.074,.042)
      if(pods)box((.25+body*.25)*s,0,.24,(1-body)*.5,.28,.43)
    }
    box(0,0,.14,.71*body,.86,tank ? .43:.67)
    if(tank){
      disc(.57,.46,.32,.35)
      disc(.89,.23,.11)
    }else{
      box(0,-.05,.81,.56*body,.57,.11)
      box(0,-.06,.92,.33,.29,.08)
    }
  }
  return new Float32Array(xyz)
}
const cache=new Map<string,ShelfAsset>()
export function referenceAsset(hash:string):ShelfAsset|undefined {
  const r=referenceInfo(hash)
  if(!r)return undefined
  if(!cache.has(hash)){
    const preview=silhouette(r)
    cache.set(hash,{name:r.name+' · reference',hash,preview,byteLength:0,triangles:preview.length/9,
      bounds:{min:[-r.width/2,-r.length/2,0],max:[r.width/2,r.length/2,r.height]}})
  }
  return cache.get(hash)
}
