import { writeFileSync } from 'node:fs'
import Module from 'manifold-3d'
import { industrialExamples,industrialMesh } from '../../src/geometry/industrialScenery'
import { binaryStl } from '../../src/geometry/binaryStl'
const api=await Module();api.setup()
for(const spec of industrialExamples){
 const mesh=industrialMesh(api,spec)
 const triangles=[]
 for(let j=0;j<mesh.indices.length;j+=3){
   const [a,b,c]=Array.from(mesh.indices.slice(j,j+3),i=>Array.from(mesh.positions.slice(i*3,i*3+3)))
   const [u,v]=[b,c].map(p=>p.map((n,k)=>n-a[k]))
   const nx=u[1]*v[2]-u[2]*v[1], ny=u[2]*v[0]-u[0]*v[2],nz=u[0]*v[1]-u[1]*v[0]
   if(nx-ny+nz<=0)continue
   const l=Math.hypot(nx,ny,nz),tone=Math.round(124+(nx*.08-ny*.27+nz*.58)/l*115)
   const points=[a,b,c].map(([x,y,z])=>[(120+6.7*(x+y)).toFixed(2),(150+3.5*(x-y)-7*z).toFixed(2)].join(',')).join(' ')
   triangles.push({depth:[a,b,c].reduce((s,[x,y,z])=>s+x-y+z,0),svg:'<polygon points="'+points+'" fill="rgb('+tone+','+(tone-8)+','+(tone-18)+')"/>'})
 }
 const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 190" role="img"><title>'+spec.kind+'</title><rect width="240" height="190" fill="#242727"/>'+triangles.sort((a,b)=>a.depth-b.depth).map(x=>x.svg).join('')+'</svg>\n'
 writeFileSync(new URL('./'+spec.kind+'.stl',import.meta.url),new Uint8Array(binaryStl(mesh)))
 writeFileSync(new URL('./'+spec.kind+'.svg',import.meta.url),svg)
}
