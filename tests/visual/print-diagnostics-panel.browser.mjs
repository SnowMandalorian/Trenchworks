// Run against the production fixture (loopback only). Playwright is optional browser tooling.
import assert from 'node:assert/strict'
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright')
const url=new URL(process.argv[2]);assert(['127.0.0.1','localhost','[::1]'].includes(url.hostname))
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']})
try {
 const page=await browser.newPage(), errors=[], workers=[]
 page.on('pageerror',e=>errors.push(String(e)));page.on('worker',w=>workers.push(w.url()))
 await page.goto(url.href)
 const input=page.getByLabel('STL to inspect')
 const upload=(name,buffer)=>input.setInputFiles({name,mimeType:'application/octet-stream',buffer})
 const tri=Buffer.alloc(134);tri.writeUInt32LE(1,80)
 const xyz=[[0,0,2],[0,1,2],[2,0,2]]
 xyz.forEach((v,j)=>v.forEach((n,k)=>tri.writeFloatLE(n,96+j*12+k*4)))
 await upload('downward.stl',tri)
 await page.getByText('Analysis completed: downward.stl').waitFor()
 for(const expected of ['2 × 1 × 0 mm','3 open edges.','1 steep downward faces above Z=0 (winding-based).','Not measured: print a mating and magnet-fit coupon.'])
   assert((await page.locator('body').innerText()).includes(expected),expected)
 await upload('bad-table.stl',Buffer.alloc(90));await page.getByRole('alert').waitFor()
 assert.match(await page.getByRole('alert').innerText(),/triangle table/);assert.equal(await page.getByText('Model measurements').count(),0)
 await upload('too-short.stl',Buffer.alloc(3));await page.getByText(/between 84 bytes/).waitFor()
 await upload('recovered.stl',tri);await page.getByText('Analysis completed: recovered.stl').waitFor()
 assert.equal(workers.length,3);assert.deepEqual(errors,[])
 console.log('PASS: three dedicated workers, genuine model results, warning flags, malformed and short inputs, stale report removal and recovery.')
} finally {await browser.close()}
