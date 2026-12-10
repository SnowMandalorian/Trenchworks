import {useId, useState} from 'react'
import './print-plate-footprint.css'

// Nominal examples, not printer profiles or a guarantee of usable clearance.
const beds = [[100,100], [120,120], [180,180], [220,220], [256,256], [250,210], [300,300]] as const
const mm=(v:number)=>v!==0&&Math.abs(v)<0.001?'less than 0.001':String(Number(v.toPrecision(6)))

export function PrintPlateFootprint({sizeMm}:{sizeMm:readonly [number,number,number]}) {
  const [index,setIndex]=useState(4)
  const titleId=useId(), [bx,by]=beds[index], [x,y]=sizeMm
  // Only spans are plotted; the source may use a centered origin or absolute coordinates.
  const k=200/Math.max(bx,by,x,y)
  const rect=(w:number,h:number)=>({x:120-w*k/2,y:120-h*k/2,width:w*k,height:h*k})
  const dx=x-bx, dy=y-by
  const axis=(d:number)=>d>0?'over by '+mm(d)+' mm':d===0?'exact span (no margin)':mm(-d)+' mm total to spare'
  return <section className="tw-plate-view" aria-label="Plate footprint">
    <h3>Build plate footprint</h3>
    <label>Nominal bed (X × Y) <select value={index} onChange={e=>setIndex(Number(e.currentTarget.value))}>
      {beds.map(([w,h],i)=><option key={i} value={i}>{w} × {h} mm</option>)}
    </select></label>
    <figure>
      <svg viewBox="0 0 240 240" role="img" aria-labelledby={titleId}>
        <title id={titleId}>Top view: {mm(x)} × {mm(y)} mm model, centered over {bx} × {by} mm bed</title>
        <rect {...rect(bx,by)} className="tw-plate-bed"/>
        <rect {...rect(x,y)} className={dx>0||dy>0?'tw-plate-model oversized':'tw-plate-model'}/>
        <path d="M12 224h35m-4 -3 4 3 -4 3M12 224v-35m-3 4 3 -4 3 4" fill="none" stroke="currentColor"/>
        <text x="52" y="228">X</text><text x="8" y="184">Y</text>
      </svg>
      <figcaption>Solid outline: nominal bed. Dashed outline: model bounds. Same scale on X and Y.</figcaption>
    </figure>
    <p role="status"><strong>{dx>0||dy>0?'Too large in this orientation':'Within nominal XY spans'}.</strong> X: {axis(dx)}. Y: {axis(dy)}.</p>
    <p>Top view only. Centering is illustrative; it does not move or rotate your STL. Bounding boxes do not check skirts, brims, clips, height, supports, slicer placement or physical fit.</p>
  </section>
}
