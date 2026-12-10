// Pure Node neutral orthographic thumbnail of actual STL facets. Z-buffer + 3x antialiasing.
import {readFileSync,writeFileSync} from 'node:fs'
import {deflateSync} from 'node:zlib'
const file=readFileSync(new URL('orchard-skid.stl',import.meta.url)),W=380,H=230,ss=3,w=W*ss,h=H*ss
const rgb=new Uint8Array(w*h*3),depth=new Float32Array(w*h).fill(-Infinity)
for(let i=0;i<rgb.length;i+=3)rgb.set([37,43,46],i)
for(let i=0;i<file.readUInt32LE(80);i++){
 const off=84+50*i,vec=o=>[0,4,8].map(k=>file.readFloatLE(off+o+k)),n=vec(0)
 const project=([x,y,z])=>[ss*(190+15.6*(.804*x+.595*y)),ss*(151+15.6*(.322*x-.435*y-.842*z)),.54*x-.73*y+.54*z]
 if(n[0]*.54-n[1]*.73+n[2]*.54<=0)continue
 const [a,b,c]=[vec(12),vec(24),vec(36)].map(project),den=(b[1]-c[1])*(a[0]-c[0])+(c[0]-b[0])*(a[1]-c[1]);if(Math.abs(den)<1e-6)continue
 const shade=Math.round(130+82*Math.max(0,-.36*n[0]-.50*n[1]+.79*n[2]))
 for(let y=Math.max(0,Math.floor(Math.min(a[1],b[1],c[1])));y<Math.min(h,Math.ceil(Math.max(a[1],b[1],c[1])));y++)
  for(let x=Math.max(0,Math.floor(Math.min(a[0],b[0],c[0])));x<Math.min(w,Math.ceil(Math.max(a[0],b[0],c[0])));x++){
   const u=((b[1]-c[1])*(x+.5-c[0])+(c[0]-b[0])*(y+.5-c[1]))/den,v=((c[1]-a[1])*(x+.5-c[0])+(a[0]-c[0])*(y+.5-c[1]))/den,t=1-u-v
   if(Math.min(u,v,t)<-.00001)continue
   const idx=y*w+x,z=a[2]*u+b[2]*v+c[2]*t;if(z<depth[idx])continue
   depth[idx]=z;rgb.set([shade,shade-3,shade-9],idx*3)
  }
}
// PNG: unfiltered RGB rows; deterministic zlib compression.
const raw=Buffer.alloc((1+W*3)*H)
for(let y=0;y<H;y++)for(let x=0;x<W;x++)for(let ch=0;ch<3;ch++){
 let total=0;for(let dy=0;dy<ss;dy++)for(let dx=0;dx<ss;dx++)total+=rgb[3*((y*ss+dy)*w+x*ss+dx)+ch]
 raw[y*(W*3+1)+1+x*3+ch]=Math.round(total/(ss*ss))
}
function chunk(type,b){const key=Buffer.from(type),out=Buffer.alloc(b.length+12);out.writeUInt32BE(b.length);key.copy(out,4);b.copy(out,8);let crc=0xffffffff
 for(const v of Buffer.concat([key,b])){crc^=v;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}out.writeUInt32BE((crc^0xffffffff)>>>0,out.length-4);return out}
const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(W);ihdr.writeUInt32BE(H,4);ihdr[8]=8;ihdr[9]=2
writeFileSync(new URL('orchard-skid.png',import.meta.url),Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',ihdr),chunk('IDAT',deflateSync(raw,{level:9})),chunk('IEND',Buffer.alloc(0))]))
