/** Presentation only: source bounds can describe the outside envelope, not
 * the passage through a doorway or the interior of a trench. */
export function overallMeasurement(bounds:{min:readonly number[];max:readonly number[]}|undefined){
  const dimensions = bounds?.max.map((x,i)=>x-bounds.min[i])
  if(dimensions?.length!==3 || !dimensions.every(x=>Number.isFinite(x)&&x>=0))return
  const [x,y,z]=dimensions.map(x=>x.toFixed(2))
  return {footprint:x+' × '+y+' mm', height:z+' mm'}
}
export const clearOpening='Not measured'
export const checkOpening='Place the model on the Table and use a scale reference to check clearance. Overall size does not tell you the opening width or height.'
