// Production smoke test: serve dist on loopback and pass its URL as argv[2].
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {unzipSync} from 'fflate'
import {verifyStl} from '../../src/geometry/binaryStl.ts'
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const url=new URL(process.argv[2])
assert(['127.0.0.1','localhost','[::1]'].includes(url.hostname),'test only targets local builds')
const vertices=[[0,0,0],[1,0,0],[1,1,0],[0,1,0],[0,0,1],[1,0,1],[1,1,1],[0,1,1]]
const ix=[0,2,1,0,3,2,4,5,6,4,6,7,0,1,5,0,5,4,1,2,6,1,6,5,2,3,7,2,7,6,3,0,4,3,4,7]
const stl=Buffer.alloc(84+50*12);stl.writeUint32LE(12,80)
ix.forEach((v,i)=>vertices[v].forEach((p,k)=>stl.writeFloatLE(p,84+50*Math.floor(i/3)+12+12*(i%3)+4*k)))
const bin=Buffer.alloc(168)
vertices.flat().forEach((v,i)=>bin.writeFloatLE(v,4*i));ix.forEach((v,i)=>bin.writeUInt16LE(v,96+2*i))
const doc={asset:{version:'2.0'},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0}],meshes:[{primitives:[{attributes:{POSITION:0},indices:1}]}],buffers:[{byteLength:168}],bufferViews:[{buffer:0,byteLength:96},{buffer:0,byteOffset:96,byteLength:72}],accessors:[{bufferView:0,componentType:5126,count:8,type:'VEC3',min:[0,0,0],max:[1,1,1]},{bufferView:1,componentType:5123,count:36,type:'SCALAR'}]}
const raw=Buffer.from(JSON.stringify(doc)),json=Buffer.alloc(Math.ceil(raw.length/4)*4,32);raw.copy(json)
const glb=Buffer.alloc(28+json.length+bin.length)
for(const [i,v] of [[0,0x46546c67],[4,2],[8,glb.length],[12,json.length],[16,0x4e4f534a],[20+json.length,bin.length],[24+json.length,0x004e4942]])glb.writeUInt32LE(v,i)
json.copy(glb,20);bin.copy(glb,28+json.length)
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']})
try{
 const page=await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true})
 page.setDefaultTimeout(60000)
 const errors=[]; page.on('pageerror',e=>errors.push(String(e)))
 await page.goto(url.href)
 const ready=()=>page.waitForFunction(()=>{const s=document.querySelector('[role=status]');return s&&!s.querySelector('.busy')})
 await ready()
 const download=async control=>{const [d]=await Promise.all([page.waitForEvent('download'),control.click()]);return readFile(await d.path())}
 const fused=()=>download(page.getByRole('button',{name:/Export Fused STL/}))
 const verify=b=>verifyStl(b.buffer.slice(b.byteOffset,b.byteOffset+b.length))
 const before=await fused(); assert(verify(before)>10)
 await page.getByLabel('Wall style').selectOption('Corrugated iron');await ready()
 const edited=await fused();assert(verify(edited)>10);assert.notDeepEqual(before,edited)
 for(const [name,buffer] of [['Smoke STL.stl',stl],['Smoke GLB.glb',glb]]){
   await page.getByLabel('Prop mesh file').setInputFiles({name,mimeType:'application/octet-stream',buffer})
   await page.getByRole('button',{name:'Add to library'}).click()
   await page.getByRole('status').filter({hasText:name.split('.')[0]+' added to the parts library.'}).waitFor()
   console.log('Worker imported',name)
 }
 const split=Object.entries(unzipSync(await download(page.getByRole('button',{name:/Hybrid Export/}))))
 assert.deepEqual(split.map(([name])=>name.match(/(base_04mm|props_02mm)\.stl$/)?.[1]).sort(),['base_04mm','props_02mm'])
 split.forEach(([,b])=>assert(verify(b)>10))
 const baseline=await fused()
 await page.getByRole('button',{name:'Tile Studio',exact:true}).click()
 const modal=page.getByRole('dialog',{name:'Tile Studio'})
 await modal.getByRole('button',{name:'Take snapshot'}).click()
 const png=await download(modal.getByRole('link',{name:'Save styled PNG'}))
 assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a')
 assert.equal(png.readUInt32BE(16),960);assert.equal(png.readUInt32BE(20),720)
 await modal.getByRole('button',{name:'Close'}).click()
 assert.deepEqual(await fused(),baseline);assert.deepEqual(errors,[])
 console.log('PASS: edited geometry; imported STL + GLB; valid fused and split STL members; 960×720 PNG; identical printable bytes after Studio.')
} finally{await browser.close()}
