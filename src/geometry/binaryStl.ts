import type {MeshData} from './buildTile'

function normal(a:ArrayLike<number>,b:ArrayLike<number>,c:ArrayLike<number>){
 const x=b[0]-a[0],y=b[1]-a[1],z=b[2]-a[2],i=c[0]-a[0],j=c[1]-a[1],k=c[2]-a[2]
 return [y*k-z*j,z*i-x*k,x*j-y*i]
}
export function verifyStl(bytes:ArrayBuffer,expectedShells=1){
 return inspectStl(bytes,expectedShells,true).facets
}
// Always finish topology checks on supported parts. This never issues a strict pass.
export function inspectStl(bytes:ArrayBuffer,expectedShells=1,strict=false){
 let steep=0
 const data=new DataView(bytes),n=data.getUint32(80,true)
 if(!n||84+n*50!==bytes.byteLength)throw Error('Invalid STL triangle table.')
 const vertices=new Map<string,number>(),edges=new Map<number,number>(),parent=new Int32Array(n)
 const radix=n*3+1,points=[new Float32Array(3),new Float32Array(3),new Float32Array(3)],ids=new Int32Array(3)
 for(let i=0;i<n;i++)parent[i]=i
 const root=(i:number)=>{while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i]}return i}
 for(let i=0;i<n;i++){
   for(let j=0;j<3;j++){
    const p=points[j];for(let k=0;k<3;k++)p[k]=data.getFloat32(96+i*50+j*12+k*4,true)
    if(!Number.isFinite(p[0]+p[1]+p[2]))throw Error('Invalid STL coordinate.')
    const key=p[0]+','+p[1]+','+p[2];let id=vertices.get(key)
    if(id===undefined){id=vertices.size;vertices.set(key,id)}ids[j]=id
   }
   const v=normal(points[0],points[1],points[2]),length=Math.hypot(...v)
   if(!length)throw Error('Degenerate STL triangle.')
   if(v[2]/length < -Math.SQRT1_2-.0002 && points.some(p=>p[2]>.0001)){
    if(strict)throw Error('A downward face exceeds the 45° print limit at '+points[0].join(', ')+'.')
    steep++
   }
   for(let j=0;j<3;j++){
    const a=ids[j],b=ids[(j+1)%3],key=Math.min(a,b)*radix+Math.max(a,b),sign=a<b?1:-1,other=edges.get(key)
    if(other===undefined)edges.set(key,sign*(i+1))
    else{
      if(other===0||Math.sign(other)===sign)throw Error('The STL has a non-manifold or inconsistently wound edge.')
      parent[root(i)]=root(Math.abs(other)-1);edges.set(key,0)
    }
   }
 }
 for(const count of edges.values())if(count!==0)throw Error('The STL has an open edge.')
 let shells=0;for(let i=0;i<n;i++)if(parent[i]===i)shells++
 if(shells!==expectedShells)throw Error('Expected '+expectedShells+' closed shells, found '+shells+'.')
 return {facets:n,steep}
}
// Raw working copy only. Production export must call binaryStl below.
export function encodeMesh(mesh:MeshData){
 const n=mesh.indices.length/3,bytes=new ArrayBuffer(84+50*n),v=new DataView(bytes),p=mesh.positions,ix=mesh.indices
 new Uint8Array(bytes).set(new TextEncoder().encode('Trenchworks terrain | millimeters | Z up'))
 v.setUint32(80,n,true)
 for(let i=0;i<n;i++){
   const offset=84+50*i,a=ix[i*3]*3,b=ix[i*3+1]*3,c=ix[i*3+2]*3
   const norm=normal(p.subarray(a,a+3),p.subarray(b,b+3),p.subarray(c,c+3)),len=Math.hypot(...norm)
   for(let k=0;k<3;k++){v.setFloat32(offset+k*4,len?norm[k]/len:0,true);v.setFloat32(offset+12+k*4,p[a+k],true);v.setFloat32(offset+24+k*4,p[b+k],true);v.setFloat32(offset+36+k*4,p[c+k],true)}
 }
 return bytes
}

export function binaryStl(mesh:MeshData,expectedShells=1){
 const bytes=encodeMesh(mesh)
 verifyStl(bytes,expectedShells);return bytes
}
