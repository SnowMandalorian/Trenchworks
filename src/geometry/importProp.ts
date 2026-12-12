import type {ManifoldToplevel} from 'manifold-3d'
import {Matrix4,Mesh as ThreeMesh,Vector3,Quaternion} from 'three'
import {Builder,extract,importedMeshes,type MeshData} from './buildTile'
import {LIBRARY,type Kind,type Zone,type PropDefinition} from './profile'
export interface ImportSettings {name:string;zone:Zone;sizeMm:number;face:'-Z'|'+Z'|'-Y'|'+Y'|'-X'|'+X'}
const normals:Record<ImportSettings['face'],number[]>={'-Z':[0,0,-1],'+Z':[0,0,1],'-Y':[0,-1,0],'+Y':[0,1,0],'-X':[-1,0,0],'+X':[1,0,0]}
export async function triangles(name:string,data:ArrayBuffer){
 if(data.byteLength>24*1024*1024)throw Error('Choose a prop under 24 MB.')
 const points:number[]=[],indices:number[]=[]
 const append=(mesh:ThreeMesh,matrix:Matrix4)=>{
   const g=mesh.geometry,p=g.getAttribute('position'),index=g.index
   if(!p)throw Error('The mesh has no positions.')
   const n=index?.count??p.count
   if(n%3||indices.length+n>540000)throw Error('Use a triangle mesh with at most 180,000 triangles.')
   const base=points.length/3,v=new Vector3()
   for(let i=0;i<p.count;i++){v.fromBufferAttribute(p,i).applyMatrix4(matrix);if(!Number.isFinite(v.x+v.y+v.z))throw Error('Invalid vertex position.');points.push(v.x,v.y,v.z)}
   const flip=matrix.determinant()<0
   for(let i=0;i<n;i+=3)for(const k of flip?[0,2,1]:[0,1,2])indices.push(base+(index?index.getX(i+k):i+k))
 }
 if(/[.]stl$/i.test(name)){
   const {STLLoader}=await import('three/examples/jsm/loaders/STLLoader.js')
   const g=new STLLoader().parse(data);try{append(new ThreeMesh(g),new Matrix4())}finally{g.dispose()}
 }else if(/[.]glb$/i.test(name)){
   const v=new DataView(data);if(data.byteLength<20||v.getUint32(0,true)!==0x46546c67)throw Error('Invalid GLB header.')
   const json=JSON.parse(new TextDecoder().decode(new Uint8Array(data,20,v.getUint32(12,true))))
   for(const r of [...(json.buffers??[]),...(json.images??[])])if(r.uri&&!r.uri.startsWith('data:'))throw Error('Embed all resources in the GLB before importing.')
   // Print geometry needs no texture decoding or network access.
   const {GLTFLoader}=await import('three/examples/jsm/loaders/GLTFLoader.js')
   const gltf=await new GLTFLoader().parseAsync(data,'');gltf.scene.updateMatrixWorld(true)
   const yToZ=new Matrix4().makeRotationX(Math.PI/2)
   gltf.scene.traverse(obj=>{const m=obj as ThreeMesh;if(m.isMesh){append(m,new Matrix4().multiplyMatrices(yToZ,m.matrixWorld));m.geometry.dispose()}})
 }else throw Error('Choose an STL or GLB file.')
 if(!indices.length)throw Error('No printable triangles were found.')
 return {points,indices}
}
export async function importProp(api:ManifoldToplevel,data:ArrayBuffer,settings:ImportSettings){
 const {points,indices}=await triangles(settings.name,data),b=new Builder(api)
 if(!Number.isFinite(settings.sizeMm)||settings.sizeMm<=0||settings.sizeMm>256)throw Error('Set the longest dimension between 0 and 256 mm.')
 const wall=settings.zone==='TRENCH_WALL'
 const q=new Quaternion().setFromUnitVectors(new Vector3(...normals[settings.face]),wall?new Vector3(0,-1,0):new Vector3(0,0,-1))
 const lo=new Vector3(Infinity,Infinity,Infinity),hi=new Vector3(-Infinity,-Infinity,-Infinity),v=new Vector3()
 for(let i=0;i<points.length;i+=3){v.fromArray(points,i).applyQuaternion(q);lo.min(v);hi.max(v);v.toArray(points,i)}
 const span=hi.clone().sub(lo),factor=settings.sizeMm/Math.max(span.x,span.y,span.z)
 const origin=hi.clone().add(lo).multiplyScalar(.5);origin.z=lo.z
 for(let i=0;i<points.length;i+=3)v.fromArray(points,i).sub(origin).multiplyScalar(factor).toArray(points,i)
 try{
  const mesh=new api.Mesh({numProp:3,vertProperties:new Float32Array(points),triVerts:new Uint32Array(indices)})
  mesh.merge()
  const raw=b.keep(new api.Manifold(mesh))
  if(raw.status()!=='NoError'||raw.volume()<=0)throw Error('Non-manifold import. Close holes and check face winding before importing.')
  const pieces=raw.decompose().map(s=>b.keep(s)),solid=b.union(pieces),shells=solid.decompose()
  try{if(shells.length!==1)throw Error('Import one connected watertight prop at a time.')}finally{shells.forEach(s=>s.delete())}
  const item=extract(b.mark(solid,'crate'),b)
  const kind:Kind=('import-'+crypto.randomUUID()) as Kind
  const def:PropDefinition={label:settings.name.replace(/[.][^.]+$/,''),allowedZones:[settings.zone],width:span.x*factor,depth:span.y*factor,height:span.z*factor,embedDepthMm:wall?.8:.6,allowRotate90:!wall}
  LIBRARY[kind]=def;importedMeshes.set(kind,item)
  return {kind,def,item}
 }finally{b.release()}
}
