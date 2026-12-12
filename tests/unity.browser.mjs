import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright')
const app=new URL(process.env.TRENCHWORKS_URL||'http://127.0.0.1:4173/')
assert.equal(app.hostname,'127.0.0.1')
const browser=await chromium.launch({args:['--enable-unsafe-swiftshader']})
const context=await browser.newContext({viewport:{width:1440,height:960}})
const errors=[]
context.on('page',p=>p.on('pageerror',e=>errors.push(e.message)))
const button=(p,name)=>p.getByRole('button',{name,exact:true})
async function go(p,name,popup){
  await button(p,'Workspaces').click()
  const menu=p.getByRole('navigation',{name:'Trenchworks workspaces'})
  assert.equal(await menu.getByRole('link').count(),3)
  const link=menu.getByRole('link',{name:new RegExp(name)})
  const target=popup?p.waitForEvent('popup'):p
  await link.click()
  return target
}
async function download(p,name){
  const [d]=await Promise.all([p.waitForEvent('download'),button(p,name).click()])
  return readFile(await d.path())
}
const ready=p=>p.locator('header button[title^=Undo]:enabled').waitFor()
const upload=(name,buffer)=>({name,buffer,mimeType:'application/octet-stream'})
try {
  const home=await context.newPage()
  await home.goto(app.href)
  const board=await go(home,'Battlefield Designer',true)
  await board.locator('#grid button').first().waitFor()
  const field=await go(board,'Field Studio',true)
  await ready(field)
  if(process.env.UNITY_SHELF){
    const rows=await field.evaluate(()=>fetch('/field-shelf.json').then(r=>r.json()))
    console.log('Shelf',rows.length)
    assert.equal((await context.request.get(new URL('field-shelf.json',app).href)).status(),404)
    const first=rows.find(r=>r.thumb&&!r.dense)
    await field.getByPlaceholder('Search kits and creators').fill(first.title)
    const card=field.getByTitle(first.title,{exact:true}).first()
    await card.locator('img').evaluate(img=>img.decode())
    await card.click()
    await ready(field)
    assert.match(await field.locator('.legend').innerText(),/1 placed/)
    await field.reload()
    await ready(field)
    assert.match(await field.locator('.legend').innerText(),/1 placed/)
    await button(field,'Clear field').click()
    await button(field,'Open local trench example').click()
    await ready(field)
    const legend=await field.locator('.legend').innerText()
    console.log(legend)
    assert.match(legend,/85 placed.*8 meshes/)
    const backup=await download(field,'Save .field')
    await field.reload()
    await ready(field)
    assert.equal(await field.locator('.legend').innerText(),legend)
    if(process.env.MIGRATION_URL){
      const other=new URL(process.env.MIGRATION_URL)
      assert.equal(other.hostname,'127.0.0.1')
      assert.notEqual(other.origin,app.origin)
      const dest=await context.newPage()
      await dest.goto(new URL('src/field/index.html',other).href)
      await ready(dest)
      await dest.getByLabel('Open',{exact:true}).setInputFiles(upload('migration.field',backup))
      await ready(dest)
      assert.equal(await dest.locator('.legend').innerText(),legend)
      await dest.goto(new URL('src/foundry/index.html',other).href)
      await dest.locator('fieldset:enabled').waitFor()
      const archive=await download(dest,'Back up all')
      await field.getByLabel('Open',{exact:true}).setInputFiles(upload('library.iron',archive))
      await ready(field)
      assert.equal(await field.locator('.legend').innerText(),legend)
      console.log('Portable cross-origin round trip',backup.length,archive.length)
      await dest.close()
    }
    const receipt=JSON.parse(await readFile(process.env.DENSE_FIXTURES+'/expected.json','utf8'))
    for(const row of receipt){
      await field.getByLabel('Open dense STL',{exact:true}).setInputFiles(process.env.DENSE_FIXTURES+'/'+row.name+'.stl')
      await ready(field)
      assert.ok((await field.getByRole('dialog').innerText()).includes(row.sha256))
      await button(field,'Close').click()
    }
    await field.reload()
    await ready(field)
    await button(field,'Dense').click()
    for(const row of receipt){
      await field.locator('.cards button').filter({hasText:row.name}).click()
      await ready(field)
      const bytes=await download(field,'Download original')
      assert.equal(createHash('sha256').update(bytes).digest('hex'),row.sha256)
      console.log('Reopened exact original',row.facets)
      await button(field,'Close').click()
    }
  }
  await go(field,'Iron Foundry',false)
  await field.locator('fieldset:enabled').waitFor()
  if(process.env.UNITY_SHELF) assert.ok(await field.locator('.entry').count()>=8)
  const editor=await go(field,'Tile editor',true)
  await button(editor,'Workspaces').waitFor()
  assert.deepEqual(errors,[])
  console.log('PASS four workspaces')
}finally{await browser.close()}
