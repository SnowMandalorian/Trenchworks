// Explicit optional development cross-check, using the same Manifold engine as Trenchworks.
// Set GRAVEN_WASM_MODULE and GRAVEN_WASM_BINARY to a trusted Manifold 3.x module/binary.
import fs from 'node:fs'; import path from 'node:path'; import {pathToFileURL} from 'node:url';
const dir=process.argv[2]; const cfg=JSON.parse(fs.readFileSync(path.join(dir,'config.json'),'utf8'));
const load=(await import(pathToFileURL(process.env.GRAVEN_WASM_MODULE).href)).default;
const api=await load({wasmBinary:fs.readFileSync(process.env.GRAVEN_WASM_BINARY)});api.setup();
const M=api.Manifold, box=(a,b,c,d,e,f)=>M.cube([b-a,d-c,f-e]).translate([a,c,e]);
const chassis=M.hull(cfg.rim);const cuts=cfg.rects.map(([a,b,c,d])=>box(a,b,c,d,4,124));
const sock=M.extrude(cfg.socket,2.4).rotate([90,0,0]);
for(let q=0;q<4;q++)for(const u of [-45,45])cuts.push(sock.translate([u,60.1,12]).rotate([0,0,90*q]));
const base=M.difference([chassis,...cuts]);if(base.status()!=='NoError'||base.decompose().length!==1)throw Error('analytic chassis failed');
let result=base;
if(cfg.coupon) result=M.intersection([base,cfg.shape==='90° Corner'?box(-60,60,-60,-48,0,40):box(-60,-48,-60,60,0,40)]);
else if(cfg.scenic){
 const vb=fs.readFileSync(path.join(dir,'vertices.bin')),fb=fs.readFileSync(path.join(dir,'faces.bin'));
 const mesh=new api.Mesh({numProp:3,vertProperties:new Float32Array(vb.buffer,vb.byteOffset,vb.byteLength/4),triVerts:new Uint32Array(fb.buffer,fb.byteOffset,fb.byteLength/4)});
 mesh.merge(); const s=new M(mesh);if(s.status()!=='NoError')throw Error('MC mesh rejected: '+s.status());
 const scenic=M.intersection([s,box(-55,55,-55,55,2.2,102.2)]),h=cfg.replace_half;
 result=M.union([M.difference([base,box(-h,h,-h,h,cfg.replace_bottom,102.5)]),scenic]);
}
if(result.status()!=='NoError')throw Error('final CSG failed: '+result.status());
const pieces=result.decompose().sort((a,b)=>b.volume()-a.volume());
if(!pieces.length||pieces[0].volume()<=0)throw Error('no positive solid');
const removed=pieces.slice(1).map(p=>p.volume());if(removed.some(x=>x>2))throw Error('detached components >2 mm3: '+removed);
const stock=pieces[0].simplify(.001).getMesh(), v=new Float32Array(stock.vertProperties.length/stock.numProp*3);
for(let i=0;i<v.length/3;i++)for(let j=0;j<3;j++)v[i*3+j]=stock.vertProperties[i*stock.numProp+j];
fs.writeFileSync(path.join(dir,'result-vertices.bin'),Buffer.from(v.buffer));fs.writeFileSync(path.join(dir,'result-faces.bin'),Buffer.from(stock.triVerts.buffer,stock.triVerts.byteOffset,stock.triVerts.byteLength));
fs.writeFileSync(path.join(dir,'result.json'),JSON.stringify({backend:'manifold-3d-WASM-development',discarded_component_volumes_mm3:removed,connected_shells:pieces[0].decompose().length}));
