// Production TW-008E fixture; use the tracked real Straight tile, not a synthetic mock mesh.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright')
const url=new URL(process.argv[2]);assert(['127.0.0.1','localhost','[::1]'].includes(url.hostname))
const file=new URL('../../examples/Straight-duckboards.stl',import.meta.url)
const src=await readFile(file)
function dims(b){
 const lo=[Infinity,Infinity],hi=[-Infinity,-Infinity]
 for(let i=0;i<b.readUInt32LE(80);i++)for(let j=0;j<3;j++)for(let k=0;k<2;k++){
   const n=b.readFloatLE(96+50*i+12*j+4*k);lo[k]=Math.min(lo[k],n);hi[k]=Math.max(hi[k],n)
 }
 return hi.map((n,k)=>n-lo[k])
}
const [x,y]=dims(src);assert.equal(x,120);assert.equal(x,y)
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']})
try{
 for(const viewport of [{width:1280,height:800},{width:360,height:740}]){
   const p=await browser.newPage({viewport}),errors=[]
   p.on('pageerror',e=>errors.push(String(e)))
   await p.goto(url.href)
   await p.getByLabel('STL to inspect').setInputFiles({name:'Straight-duckboards.stl',mimeType:'application/octet-stream',buffer:src})
   const view=p.getByRole('region',{name:'Plate footprint'});await view.waitFor()
   const picture=view.getByRole('img')
   assert.equal(await picture.getAttribute('aria-labelledby')!==null,true)
   assert.match(await view.getByRole('status').innerText(),/Within nominal XY spans/)
   await view.getByRole('combobox').selectOption({label:'100 × 100 mm'})
   assert((await view.getByRole('status').innerText()).includes('X: over by '+(x-100)+' mm. Y: over by '+(y-100)+' mm.'))
   const rects=await view.locator('svg rect').evaluateAll(nodes=>nodes.map(n=>[n.x.baseVal.value,n.y.baseVal.value,n.width.baseVal.value,n.height.baseVal.value]))
   assert(Math.abs(rects[1][2]/rects[0][2]-x/100)<1e-6)
   assert(rects[1][0]>=0&&rects[1][0]+rects[1][2]<=240)
   await view.getByRole('combobox').selectOption({label:'120 × 120 mm'});assert((await view.getByRole('status').innerText()).includes('X: exact span (no margin). Y: exact span (no margin).'))
   await view.getByRole('combobox').selectOption({label:'250 × 210 mm'})
   assert((await view.getByRole('status').innerText()).includes('X: '+(250-x)+' mm total to spare. Y: '+(210-y)+' mm total to spare.'))
   assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
   assert.deepEqual(errors,[]);await p.context().close()
 }
 console.log('PASS: real exported '+x+' × '+y+' mm tile, square/rectangular and overflowing beds, same coordinate scale and unclipped shapes; desktop/mobile.')
}finally{await browser.close()}
