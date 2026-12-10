import * as THREE from 'three'
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js'
import type {Reply} from '../workers/protocol'
import type {MeshData} from '../geometry/buildTile'
import type {Board} from './model'
import {inventory,printLine} from './frontier'
import {zipSync,strToU8} from 'fflate'

const worker=()=>new Worker(new URL('../workers/geometry.worker.ts',import.meta.url),{type:'module'})
async function resolveMesh(w:Worker,document:string,revision:number,signal:AbortSignal,stl:boolean){
 function request<T extends Reply>(action:T['action'],msg:object):Promise<T>{return new Promise((ok,no)=>{
   const off=()=>{w.removeEventListener('message',message);w.removeEventListener('error',error);signal.removeEventListener('abort',abort)}
   const abort=()=>{off();no(new Error('Board changed; retry.'))}
   const error=(e:ErrorEvent)=>{off();no(Error(e.message||'Geometry worker failed'))}
   const message=(e:MessageEvent<Reply>)=>{const m=e.data;if(!('revision' in m)||m.revision!==revision)return;off();if(m.action==='error')no(Error(m.message));else if(m.action!==action)no(Error('Unexpected geometry reply'));else ok(m as T)}
   if(signal.aborted){abort();return}w.addEventListener('message',message);w.addEventListener('error',error);signal.addEventListener('abort',abort,{once:true});w.postMessage(msg)
 })}
 const r=await request<Extract<Reply,{action:'restore'}>>('restore',{action:'restore',text:document,revision,requestId:revision})
 const bytes=stl?(await request<Extract<Reply,{action:'export'}>>('export',{action:'export',tile:r.tile,revision,hybrid:false})).bytes:undefined
 return {mesh:r.mesh,bytes}
}
export async function assembly(b:Board,signal:AbortSignal,stl:boolean,status:(m:string)=>void){
 const list=inventory(b);if(!list.length)throw Error('Place at least one tile.')
 const w=worker(),meshes=new Map<string,MeshData>(),files:Record<string,Uint8Array>={},manifest:string[]=[]
 let usedBytes=0
 const abort=()=>w.terminate();signal.addEventListener('abort',abort,{once:true})
 try{for(let i=0;i<list.length;i++){
   const g=list[i];status(`Building printable mesh ${i+1} of ${list.length}…`);const {mesh,bytes}=await resolveMesh(w,g.id,i+1,signal,stl)
   usedBytes+=stl?(bytes?.byteLength||0):mesh.positions.byteLength+mesh.indices.byteLength
   if(usedBytes>96*1024*1024)throw Error('Board exceeds the 96 MiB preview/export budget; split it into smaller boards.')
   if(!stl)meshes.set(g.id,mesh)
   if(bytes){const name=String(i+1).padStart(2,'0')+'-tile-x'+g.count+'.stl';files[name]=new Uint8Array(bytes);manifest.push(printLine(b,g,name))}
 }}finally{signal.removeEventListener('abort',abort);w.terminate()}
 if(stl){files['inventory.txt']=strToU8(['Individual tiles, not a nested print plate. R=row, C=column (both start at 1); models include their listed rotation.',...manifest].join('\n'));return {meshes,zip:zipSync(files,{level:0})}}
 return {meshes,zip:undefined}
}
export function paintScene(container:HTMLElement,b:Board,meshes:Map<string,MeshData>){
 const renderer=new THREE.WebGLRenderer({antialias:true,preserveDrawingBuffer:true}),scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(35,1,0.1,20000)
 const controls=new OrbitControls(camera,renderer.domElement),geometry:THREE.BufferGeometry[]=[],materials:THREE.Material[]=[],group=new THREE.Group()
 const resources=new Map<string,THREE.BufferGeometry>()
 const palette:Record<string,string>={earth:'#9d8059',wood:'#a18864',metal:'#888d86',concrete:'#a9a394'}
 const mat=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.92,flatShading:true});materials.push(mat)
 const pitch=Math.max(...b.cards.map(c=>b.sources.find(s=>s.key===c.key)!.project.tile.size))
 const aliases=new Map<string,string>()
 for(const g of inventory(b))aliases.set(g.source.key+':'+g.c.turn,g.id)
 for(const c of b.cards){let id=aliases.get(c.key+':'+c.turn)??''
   if(!meshes.has(id)){// Identical source copies may be grouped by inventory.
     const single={...b,cards:[c]};id=inventory(single)[0].id
   }
   let geo=resources.get(id)
   if(!geo){const m=meshes.get(id)!;geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.BufferAttribute(m.positions,3));geo.setIndex(new THREE.BufferAttribute(m.indices,1));geo=geo.toNonIndexed();const colors=new Float32Array(m.indices.length*3);for(const g of m.groups){const color=new THREE.Color(palette[g.finish]??'#968467');for(let i=g.start;i<g.start+g.count;i++)color.toArray(colors,3*i)}geo.setAttribute('color',new THREE.BufferAttribute(colors,3));geo.computeVertexNormals();resources.set(id,geo);geometry.push(geo)}
   const obj=new THREE.Mesh(geo,mat);obj.position.set(c.col*pitch,-c.row*pitch,0);group.add(obj)
 }
 scene.add(group);scene.background=new THREE.Color('#222e30');scene.add(new THREE.HemisphereLight(0xffeed9,0x8ca2ab,2));const light=new THREE.DirectionalLight(0xfff0df,2.35);light.position.set(-200,-300,600);scene.add(light)
 const box=new THREE.Box3().setFromObject(group),center=box.getCenter(new THREE.Vector3()),r=box.getSize(new THREE.Vector3()).length()*.55
 camera.up.set(0,0,1);camera.position.copy(center).add(new THREE.Vector3(0.85,-1.25,1.12).normalize().multiplyScalar(r*2.9));controls.target.copy(center);controls.update()
 const render=()=>renderer.render(scene,camera);controls.addEventListener('change',render)
 container.replaceChildren(renderer.domElement);const fit=()=>{const width=container.clientWidth||500,height=Math.min(480,Math.max(280,width*.59));renderer.setSize(width,height);camera.aspect=width/height;camera.updateProjectionMatrix();render()};fit();const ro=new ResizeObserver(fit);ro.observe(container)
 return ()=>{ro.disconnect();controls.dispose();geometry.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());renderer.dispose();renderer.forceContextLoss();container.replaceChildren()}
}
