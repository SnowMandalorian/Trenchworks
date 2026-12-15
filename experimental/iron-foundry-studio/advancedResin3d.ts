import * as T from 'three'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'

export type WrapPart={id:string;faces:number;bounds:[[number,number,number],[number,number,number]];preview:number[]|Float32Array}
const colors={sculpt:0xefba59,editable:0x56a8ee,protected:0x56a8ee,unassigned:0x8290a3}
export type WrapRole=keyof typeof colors

export function makeWrapPreview(canvas:HTMLCanvasElement, selected:(id:string)=>void){
 const renderer=new T.WebGLRenderer({canvas,antialias:true})
 renderer.setClearColor(0x181b22)
 const scene=new T.Scene(), camera=new T.PerspectiveCamera(42,1,.01,10000)
 const controls=new OrbitControls(camera,canvas)
 scene.add(new T.HemisphereLight(0xffffff,0x40455c,2))
 const key=new T.DirectionalLight(0xffffff,2);key.position.set(3,-4,5);scene.add(key)
 const root=new T.Group();scene.add(root)
 const meshes=new Map<string,T.Mesh<T.BufferGeometry,T.MeshStandardMaterial>>()
 const ray=new T.Raycaster();let down:[number,number,number]|undefined
 camera.up.set(0,0,1)
 const draw=()=>{
   const w=Math.max(1,canvas.clientWidth),h=Math.max(1,canvas.clientHeight)
   renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();renderer.render(scene,camera)
 }
 const resize=new ResizeObserver(draw);resize.observe(canvas)
 controls.addEventListener('change',draw)
 const press=(e:PointerEvent)=>{down=e.isPrimary&&e.button===0?[e.clientX,e.clientY,e.pointerId]:undefined}
 const move=(e:PointerEvent)=>{
   if(down?.[2]===e.pointerId&&Math.hypot(e.clientX-down[0],e.clientY-down[1])>4)down=undefined
 }
 const clearCapture=(pid:number)=>{
   // Let OrbitControls finish its pointer-up/cancel handler first.
   queueMicrotask(()=>{if(canvas.hasPointerCapture(pid))canvas.releasePointerCapture(pid)})
 }
 const cancel=(e:PointerEvent)=>{if(down?.[2]===e.pointerId)down=undefined;clearCapture(e.pointerId)}
 const release=(e:PointerEvent)=>{
   const start=down
   cancel(e)
   if(!start||start[2]!==e.pointerId||Math.hypot(e.clientX-start[0],e.clientY-start[1])>4)return
   const r=canvas.getBoundingClientRect()
   ray.setFromCamera(new T.Vector2(2*(e.clientX-r.left)/r.width-1,1-2*(e.clientY-r.top)/r.height),camera)
   const hit=ray.intersectObjects([...meshes.values()].filter(m=>m.visible),false)[0]
   if(hit)selected(String(hit.object.userData.id))
 }
 canvas.addEventListener('pointerdown',press);canvas.addEventListener('pointermove',move);canvas.addEventListener('pointerup',release)
 canvas.addEventListener('pointercancel',cancel);canvas.addEventListener('lostpointercapture',cancel)
 function clear(){for(const m of meshes.values()){root.remove(m);m.geometry.dispose();m.material.dispose()}meshes.clear()}
 return {
   load(parts:WrapPart[],preserveCamera=false){
     clear()
     for(const p of parts){
       const g=new T.BufferGeometry()
       g.setAttribute('position',new T.Float32BufferAttribute(p.preview,3));g.computeVertexNormals()
       const m=new T.Mesh(g,new T.MeshStandardMaterial({color:colors.unassigned,side:T.DoubleSide,roughness:.9}))
       m.userData.id=p.id;root.add(m);meshes.set(p.id,m)
     }
     if(!meshes.size||preserveCamera){draw();return}
     const box=new T.Box3().setFromObject(root),center=box.getCenter(new T.Vector3()),size=box.getSize(new T.Vector3())
     const r=Math.max(1,size.length()), aspect=Math.min(1,Math.max(.15,canvas.clientWidth/Math.max(1,canvas.clientHeight)))
     camera.position.copy(center).add(new T.Vector3(1,-1,.7).normalize().multiplyScalar(r*(.8+.5/aspect)))
     camera.near=r/1000;camera.far=r*100
     controls.target.copy(center);controls.update();draw()
   },
   highlight(roles:Map<string,WrapRole>,targets:Set<string>,picked?:string,isolated=false,eligible?:Set<string>){
     for(const [id,m] of meshes){
       m.visible=eligible?eligible.has(id):(!isolated||id===picked)
       m.material.color.setHex(colors[roles.get(id)??'unassigned'])
       if(targets.has(id))m.material.color.multiplyScalar(.55)
       m.material.emissive.setHex(id===picked?0x515f83:0)
     }
     draw()
   },
   dispose(){resize.disconnect();canvas.removeEventListener('pointerdown',press);canvas.removeEventListener('pointerup',release);canvas.removeEventListener('pointermove',move);canvas.removeEventListener('pointercancel',cancel);canvas.removeEventListener('lostpointercapture',cancel);if(down)clearCapture(down[2]);down=undefined;clear();controls.dispose();renderer.dispose()}
 }
}
