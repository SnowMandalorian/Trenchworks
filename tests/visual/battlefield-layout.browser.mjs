import assert from 'node:assert/strict'
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright')
const url=new URL(process.argv[2]);assert(['localhost','127.0.0.1','[::1]'].includes(url.hostname))
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']})
try{
 const p=await browser.newPage({viewport:{width:1440,height:1000}})
 p.setDefaultTimeout(120000)
 await p.goto(new URL('src/battlefield/index.html',url).href)
 await p.getByRole('button',{name:'Load Iron Frontier example'}).click()
 await p.getByRole('button',{name:'Build 3D view'}).click()
 await p.getByText(/Rendered \d+ actual tile meshes/).waitFor()
 const grid=p.locator('#grid'),preview=p.locator('.board-preview')
 const rect=async el=>{const b=await el.boundingBox();assert(b);return b}
 let a=await rect(grid),b=await rect(preview)
 assert(a.x+a.width<=b.x);assert(b.y<a.y+a.height)
 const cells=grid.getByRole('button');assert.equal(await cells.count(),64)
 await cells.first().focus();await p.keyboard.press('Tab')
 assert(await cells.nth(1).evaluate(n=>n===document.activeElement && getComputedStyle(n).outlineStyle!=='none'))
 if(process.env.BOARD_SCREENSHOT)await p.screenshot({path:process.env.BOARD_SCREENSHOT})
 for(const width of [1024,390,320]){
   await p.setViewportSize({width,height:800})
   await p.waitForFunction(()=>document.documentElement.scrollWidth<=innerWidth)
   a=await rect(grid);b=await rect(preview);assert(a.y+a.height<=b.y)
   const controls=await p.locator('.tools :is(select,button)').evaluateAll(ns=>ns.map(n=>{const r=n.getBoundingClientRect();return [r.left,r.right,r.top,r.bottom]}))
   for(const [i,r] of controls.entries())for(const q of controls.slice(i+1))assert(r[1]<=q[0]||q[1]<=r[0]||r[3]<=q[2]||q[3]<=r[2])
   const canvas=await rect(p.locator('#scene canvas'));assert(canvas.x>=0&&canvas.x+canvas.width<=width+1)
 }
 console.log('PASS: actual 3D scene beside map on desktop, stacked at tablet/mobile widths; no overflow or toolbar collisions, 64 cells and visible keyboard focus.')
}finally{await browser.close()}
