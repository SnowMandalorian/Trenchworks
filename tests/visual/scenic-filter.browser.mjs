// Fresh production editor, existing bundled assets only. No name or format migrations.
import assert from 'node:assert/strict'
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright')
const url=new URL(process.argv[2]);assert(['127.0.0.1','localhost','[::1]'].includes(url.hostname))
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
try{
 const p=await browser.newPage({viewport:{width:1440,height:900}})
 await p.goto(url.href);const btn=name=>p.getByRole('button',{name,exact:true})
 const reel=btn('Cable reel · 14 mm'),cairn=btn('Survey cairn · 16 mm')
 await reel.waitFor();assert(await cairn.isVisible())
 const disclosure=p.getByText('Filter samples',{exact:true})
 const search=p.getByRole('searchbox',{name:'Search samples'}),category=p.getByLabel('Sample category')
 assert(!(await search.isVisible()));await disclosure.focus();await disclosure.press('Enter')
 await category.selectOption('Industrial');assert(await reel.isVisible());assert.equal(await cairn.count(),0)
 await search.fill('rock');assert(await p.getByText('No matching samples.',{exact:false}).isVisible())
 await btn('Reset filters').click();assert(await reel.isVisible());assert(await cairn.isVisible())
 await search.fill('  STONES  mark  ');assert.equal(await reel.count(),0);await cairn.click()
 await p.getByText('Survey cairn.stl',{exact:true}).waitFor()
 await disclosure.click();await reel.waitFor();assert(await cairn.isVisible());assert(!(await search.isVisible()))
 await btn('Add to library').click();await p.getByRole('status').filter({hasText:'Survey cairn added'}).waitFor()
 console.log('PASS: unobtrusive filter, keyboard disclosure, category, multiword alias, empty intersection, reset and selected sample import.')
}finally{await browser.close()}
