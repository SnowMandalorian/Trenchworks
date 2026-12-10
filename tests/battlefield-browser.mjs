// Run against the dev or built entry. Accepts installed Playwright or supplied runtime paths.
import assert from 'node:assert/strict'
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright')
const b=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,headless:true})
try{
 const p=await b.newPage(),errors=[]
 p.on('pageerror',e=>errors.push(String(e)))
 await p.goto(process.env.BATTLEFIELD_URL||'http://127.0.0.1:4198/src/battlefield/index.html')
 const cells=p.locator('#grid button'),report=p.locator('#report')
 await cells.nth(0).click();await cells.nth(2).click()
 assert.match(await report.innerText(),/^0 seams compared. Place two/)
 await cells.nth(1).click();assert.match(await report.innerText(),/^2 seams compared. No digital edge mismatches/)
 await p.locator('#rotate').click();const negative=await report.innerText()
 assert.match(negative,/^2 seams compared/);assert.equal(negative.match(/do not line up/g)?.length,2)
 assert.deepEqual(errors,[]);console.log('PASS: disconnected grid, matching seams, rotated mismatches; distinct seam count.')
}finally{await b.close()}
