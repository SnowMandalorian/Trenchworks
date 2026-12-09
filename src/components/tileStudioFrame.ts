// Pure fit calculations; units and coordinates stay in the existing Three world frame.
export type StudioView = 'isometric' | 'top'
type XYZ = { x: number; y: number; z: number }

export function fitTileStudio(min: XYZ, max: XYZ, view: StudioView, aspect: number) {
  const dx=max.x-min.x, dy=max.y-min.y, dz=max.z-min.z
  const radius=Math.hypot(dx,dy,dz)*.5
  if (![min.x,min.y,min.z,max.x,max.y,max.z,radius,aspect].every(Number.isFinite) ||
      dx<0 || dy<0 || dz<0 || radius<=0 || aspect<=0) {
    throw new Error('Cannot frame an empty or invalid tile.')
  }
  const center={x:min.x+dx*.5, y:min.y+dy*.5, z:min.z+dz*.5}
  const iso=Math.hypot(1,.94,1)
  const direction=view==='top'?{x:0,y:1,z:0}:{x:1/iso,y:.94/iso,z:1/iso}
  const up=view==='top'?{x:0,y:0,z:-1}:{x:0,y:1,z:0}
  const h=Math.SQRT1_2
  const extentX=view==='top'?dx*.5:(dx+dz)*.5*h
  const extentY=view==='top'?dz*.5:((dx+dz)*direction.y+dy*2*direction.x)*.5*h
  const half=Math.max(1.12*Math.max(extentY,extentX/aspect),radius*.02)
  return {center,direction,up,radius,half}
}
