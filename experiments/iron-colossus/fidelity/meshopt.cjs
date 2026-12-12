// Adapter for repository-pinned meshoptimizer 0.22.0. Private binary scratch between processes.
'use strict';
const fs = require('node:fs'), path = require('node:path');
const { MeshoptSimplifier: s } = require(process.env.COLOSSUS_MESHOPT || 'meshoptimizer');
const [dir, rawRatio, method] = process.argv.slice(2);
const typed = (name, Type) => {const b = fs.readFileSync(path.join(dir,name)); return new Type(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength));};
(async()=>{
  if(!s.supported) throw Error('WASM SIMD unavailable');
  await s.ready;
  const v=typed('v.f32',Float32Array), f=typed('f.u32',Uint32Array), r=Number(rawRatio);
  if(!(r>0&&r<1)||!['meshopt','normal-weighted'].includes(method)) throw Error('invalid arguments');
  const count=3*Math.max(1,Math.floor(f.length*r/3));
  let result;
  if(method==='normal-weighted'){
    s.useExperimentalFeatures=true;
    result=s.simplifyWithAttributes(f,v,3,typed('n.f32',Float32Array),3,[0.25,0.25,0.25],null,count,1,['LockBorder']);
  }else result=s.simplify(f,v,3,count,1,['LockBorder']);
  const [indices,error]=result;
  fs.writeFileSync(path.join(dir,'out.u32'), Buffer.from(indices.buffer,indices.byteOffset,indices.byteLength));
  console.log(JSON.stringify({relativeKernelError:error,actualFaces:indices.length/3}));
})().catch(e=>{console.error(e);process.exitCode=1;});
