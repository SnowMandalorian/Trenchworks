'use strict'
function box(lo,hi,inside=false) {
  const verts = Array.from({length:8}, (_,v) => lo.map((x,k) => v & 1<<k ? hi[k] : x))
  const faces=[]
  for (let k=0;k<3;k++) {
    const x=1<<((k+1)%3), y=1<<((k+2)%3)
    for (const side of [0,1]) {
      const s=side<<k
      for (const f of [[s,s+x,s+x+y],[s,s+x+y,s+y]]) {
        faces.push((Boolean(side)===inside ? f.reverse() : f).flatMap(i=>verts[i]))
      }
    }
  }
  return faces
}
function stl(faces) {
  const b=Buffer.alloc(84+50*faces.length)
  b.fill(32,0,80); b.write('IFS analytic control')
  b.writeUInt32LE(faces.length,80)
  faces.forEach((face,i)=>face.forEach((v,k)=>b.writeFloatLE(v,84+50*i+12+4*k)))
  return b
}
module.exports = {
  sourceA:stl([...box([0,0,0],[20,18,10]),...box([1,1,1],[2,2,2],true)]),
  sourceB:stl(box([13.5,2.75,6.5],[29,20.5,14.5])),
}
