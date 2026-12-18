'use strict'
const assert=require('node:assert/strict')
const fs=require('node:fs/promises')
const path=require('node:path')
const test=require('node:test')
const {performance}=require('node:perf_hooks')
const {createSourceFolders,mountSourceFolders}=require('./toyboxSources.cjs')
const {fixture}=require('./toyboxSyntheticResume.cjs')
const newProfile=f=>path.join(path.dirname(f.root),'ordinary-profile')
async function shell(f,name){
  const p=path.join(f.root,name);await fs.mkdir(p);return p
}
async function build(f,groups,files,excludedEvery=20){
  const expected=[]
  for(let j=0;j<groups;j++){
    const name='group-'+String(j).padStart(2,'0'), dir=await shell(f,name)
    for(let i=0;i<files;i+=50)await Promise.all(Array.from({length:Math.min(50,files-i)},(_,k)=>{
      const n=i+k, ext=n%excludedEvery===excludedEvery-1?'.txt':n%3===0?'.STL':'.stl'
      const file='item-'+String(n).padStart(4,'0')+ext
      if(ext!=='.txt')expected.push(name+'/'+file)
      return fs.writeFile(path.join(dir,file),'synthetic')
    }))
  }
  return expected.sort()
}
async function finish(f,r,limit=100){
  for(let i=0;r.resumable&&i<limit;i++)r=await createSourceFolders(newProfile(f),f.cap).scan(f.id)
  assert.equal(r.resumable,false,'fixture traversal did not terminate')
  return r
}
test('real source scan entry holds and resumes 27,000 synthetic files after two killed checkpoint writers',async t=>{
  let kill=false
  const f=await fixture(()=>{const value=kill;kill=false;return value})
  t.after(f.close)
  const expected=await build(f,27,1000)
  assert.equal(expected.length,25650)
  const ordinary=createSourceFolders(newProfile(f))
  await assert.rejects(ordinary.scan(f.id),/access was removed/)
  assert.throws(()=>createSourceFolders(newProfile(f),{id:f.id,root:f.root}),/requires a generated fixture/)
  const calls=new Map()
  const webContents={mainFrame:{url:'app://test/index.html'}}
  mountSourceFolders({ipcMain:{handle:(name,fn)=>calls.set(name,fn)},
    app:{getPath:()=>newProfile(f)},dialog:{},
    entry:'app://test/index.html',getWindow:()=>({isDestroyed:()=>false,webContents})})
  await assert.rejects(calls.get('ifs-source:scan')({sender:webContents,senderFrame:webContents.mainFrame},f.id),/access was removed/)
  assert.deepEqual(await ordinary.list(),[])
  const start=performance.now()
  let scans=0, readOpens=0, checkpoints=[]
  const originals={open:fs.open,readFile:fs.readFile}
  for(const k of Object.keys(originals))fs[k]=function(file,...args){
    if(typeof file==='string'&&file.startsWith(f.root+path.sep)&&/\.stl$/i.test(file))readOpens++
    return originals[k](file,...args)
  }
  try{
    const page=async()=>{scans++;return createSourceFolders(newProfile(f),f.cap).scan(f.id)}
    let r=await page()
    for(const boundary of [10000,18000]){
      while(r.items.length<boundary&&r.resumable)r=await page()
      assert(r.items.length>=boundary)
      assert.equal(r.complete,false)
      const bytes=await fs.readFile(f.checkpoint)
      checkpoints.push(r.items.length)
      kill=true
      await assert.rejects(page(),/interrupted before commit/)
      assert.deepEqual(await fs.readFile(f.checkpoint),bytes)
      if(f.dropDecodedCache)f.dropDecodedCache()
      const next=await page()
      assert(next.items.length>=r.items.length)
      assert.equal(next.complete,false)
      r=next
    }
    while(r.resumable&&scans<100)r=await page()
    assert.equal(r.complete,true)
    assert.equal(r.skipped,0)
    const paths=r.items.map(x=>x.relativePath).sort()
    assert.deepEqual(paths,expected)
    assert.equal(new Set(r.items.map(x=>x.id)).size,expected.length)
    await assert.rejects(createSourceFolders(newProfile(f),f.cap).read(f.id,r.items[0].id,0,1),/access was removed/)
    assert.equal(readOpens,0)
    t.diagnostic(JSON.stringify({receiptBytes:(await Promise.all((await fs.readdir(path.dirname(f.checkpoint))).filter(n=>n==='checkpoint.json'||/^rows-.*\.gz$/.test(n)).map(async n=>(await fs.stat(path.join(path.dirname(f.checkpoint),n))).size))).reduce((a,b)=>a+b,0),found:paths.length,interruptedAt:checkpoints,calls:scans,payloadOpensOrReadFiles:readOpens,
      elapsedMs:Math.round(performance.now()-start),processPeakRSSMiB:+(process.resourceUsage().maxRSS/1024).toFixed(1)}))
  }finally{for(const [key,value] of Object.entries(originals))fs[key]=value}
})
test('changed, denied and linked subtrees leave partial with readable sibling retained',async t=>{
  const f=await fixture();t.after(f.close)
  const a=await shell(f,'a-active')
  const b=await shell(f,'b-denied')
  const c=await shell(f,'c-readable')
  for(let i=0;i<800;i+=50)await Promise.all(Array.from({length:50},(_,j)=>
    fs.writeFile(path.join(a,'sample-'+String(i+j).padStart(4,'0')+'.stl'),'fixture')))
  await fs.writeFile(path.join(b,'unreadable.stl'),'fixture')
  await fs.writeFile(path.join(c,'readable.stl'),'fixture')
  await fs.symlink(c,path.join(f.root,'d-link'))
  assert.notEqual(process.getuid(),0,'permission control requires an ordinary user')
  await fs.chmod(b,0)
  try {
    let r=await createSourceFolders(newProfile(f),f.cap).scan(f.id)
    assert(r.items.length>0&&r.items.length<800)
    assert.equal(r.complete,false)
    await fs.writeFile(path.join(a,'changed.stl'),'fixture')
    r=await finish(f,r)
    assert.equal(r.complete,false)
    assert(r.skipped>=3)
    assert(r.items.some(x=>x.relativePath==='c-readable/readable.stl'))
    assert(!r.items.some(x=>x.relativePath==='b-denied/unreadable.stl'||x.relativePath.startsWith('d-link/')))
  } finally {await fs.chmod(b,0o700)}
})
test('missing and replaced generated roots cannot reuse an old completion receipt',async t=>{
  const f=await fixture();t.after(f.close)
  await fs.writeFile(path.join(f.root,'test.stl'),'fixture')
  const scan=()=>createSourceFolders(newProfile(f),f.cap).scan(f.id)
  const first=await scan()
  assert.equal(first.complete,true)
  await fs.rename(f.root,f.root+'-moved')
  let r=await scan()
  assert.equal(r.complete,false);assert.equal(r.resumable,false);assert(r.skipped>0)
  await fs.mkdir(f.root)
  await fs.writeFile(path.join(f.root,'wrong.stl'),'fixture')
  r=await scan()
  assert.equal(r.complete,false)
  assert(!r.items.some(x=>x.relativePath==='wrong.stl'))
})
test('explicit skips cannot collapse into complete, malformed checkpoints do not silently restart',async t=>{
  const f=await fixture();t.after(f.close)
  await fs.writeFile(path.join(f.root,'one.stl'),'fixture')
  await fs.writeFile(path.join(f.root,'empty.stl'),'')
  const sparse=await fs.open(path.join(f.root,'too-big.stl'),'wx')
  try {await sparse.truncate(268_435_457)} finally {await sparse.close()}
  const scan=()=>createSourceFolders(newProfile(f),f.cap).scan(f.id)
  const r=await scan()
  assert.equal(r.complete,false)
  assert.equal(r.resumable,false)
  assert.equal(r.skipped,2)
  assert.deepEqual(r.items.map(x=>x.name),['one.stl'])
  await fs.writeFile(f.checkpoint,'{"version":999}')
  await assert.rejects(scan(),/Invalid fixture checkpoint/)
})

test('a cold reader refuses a corrupt committed row segment',async t=>{
  const f=await fixture();t.after(f.close)
  await fs.writeFile(path.join(f.root,'one.stl'),'fixture')
  const scan=()=>createSourceFolders(newProfile(f),f.cap).scan(f.id)
  assert.equal((await scan()).complete,true)
  const [{id}]=JSON.parse(await fs.readFile(f.checkpoint,'utf8')).segments
  const segment=path.join(path.dirname(f.checkpoint),'rows-'+id+'.gz')
  const data=await fs.readFile(segment)
  data[0]^=1
  await fs.writeFile(segment,data)
  f.dropDecodedCache()
  await assert.rejects(scan(),/Invalid fixture checkpoint segment/)
})
test('test-only paged grants cross ordinary cap without reporting complete while pages remain',async t=>{
  const f=await fixture();t.after(f.close)
  const expected=await build(f,11,1000)
  const ordinary=createSourceFolders(newProfile(f))
  assert.equal(ordinary.scanPage,undefined)
  assert.throws(()=>createSourceFolders(newProfile(f),undefined,{fixturePagination:true}),/requires a generated fixture/)
  await fs.mkdir(newProfile(f))
  const grant=await ordinary.add(f.root)
  const capped=await ordinary.scan(grant.id)
  assert.equal(capped.items.length,10000)
  assert.equal(capped.complete,false)
  const paged=createSourceFolders(newProfile(f),f.cap,{fixturePagination:true})
  await assert.rejects(paged.scanPage(grant.id),/requires the generated fixture grant/)
  let next=0,pages=0,paths=[]
  do {
    const page=await paged.scanPage(f.id,next)
    assert(page.items.length<=500)
    paths.push(...page.items.map(x=>x.relativePath))
    next=page.next
    assert.equal(page.complete,next===null)
    assert(++pages<100)
  } while(next!==null)
  assert.deepEqual(paths.sort(),expected)
})
test('revoking a generated grant during a checkpoint suppresses page and full-scan completion',async t=>{
  let paged, f
  f=await fixture(()=>{paged.revokeFixtureGrant(f.id);return false});t.after(f.close)
  await fs.writeFile(path.join(f.root,'one.stl'),'fixture')
  paged=createSourceFolders(newProfile(f),f.cap,{fixturePagination:true})
  const expected={items:[],next:null,complete:false,skipped:1}
  assert.deepEqual(await paged.scanPage(f.id),expected)
  assert.deepEqual(await createSourceFolders(newProfile(f),f.cap,{fixturePagination:true}).scanPage(f.id),expected)
})

function testPaging(f){
  const {mountFixturePaging}=require('../tests/toybox_fixture_paging_ipc.cjs')
  const calls=new Map()
  const entry='app://fixture/index.html'
  const webContents={mainFrame:{url:entry}}
  mountFixturePaging({ipcMain:{handle:(name,fn)=>calls.set(name,fn)},
    window:{isDestroyed:()=>false,webContents},entry,profile:newProfile(f),cap:f.cap,id:f.id})
  const event={sender:webContents,senderFrame:webContents.mainFrame}
  return {call:(name,...args)=>calls.get('ifs-fixture-inventory:'+name)(event,...args),
    foreign:()=>calls.get('ifs-fixture-inventory:next')({sender:{}},f.id)}
}
test('isolated IPC delivers fixture metadata in bounded acknowledged pages',async t=>{
  const f=await fixture();t.after(f.close)
  // Opt-in for a wider directory traversal without exceeding the existing
  // 32,768 eligible-model fixture safeguard. No runtime setting is changed.
  const wide=process.env.IFS_TEST_WIDE_INVENTORY==='1'
  const entries=wide?54_000:27_000
  const expected=await build(f,wide?54:27,1000,wide?2:20)
  assert.equal(expected.length,wide?27_000:25_650)
  const h=testPaging(f)
  assert.throws(h.foreign,/fixture window/)
  let result,maxPage=0,maxPageBytes=0,pages=0
  const paths=[]
  const start=performance.now()
  do{
    const page=await h.call('next')
    assert.equal(page.complete,false)
    assert(page.items.length<=500)
    if(!pages){
      await assert.rejects(h.call('next'),/Acknowledge/)
      assert.throws(()=>h.call('ack','wrong'),/Unknown/)
    }
    paths.push(...page.items.map(x=>x.relativePath))
    maxPage=Math.max(maxPage,page.items.length)
    maxPageBytes=Math.max(maxPageBytes,Buffer.byteLength(JSON.stringify(page)))
    result=h.call('ack',page.delivery)
    assert.throws(()=>h.call('ack',page.delivery),/Unknown/)
    assert(++pages<100)
    if(!result.done)assert.equal(result.complete,false)
  }while(!result.done)
  assert.equal(result.complete,true)
  assert.deepEqual(paths.sort(),expected)
  t.diagnostic(JSON.stringify({entries,cumulativeRows:paths.length,pages,maxPage,maxPageBytes,elapsedMs:Math.round(performance.now()-start),processPeakRSSMiB:+(process.resourceUsage().maxRSS/1024).toFixed(1)}))
})
test('cancellation during delivery and revocation during checkpoint cannot acknowledge completion',async t=>{
  const f=await fixture();t.after(f.close)
  await fs.writeFile(path.join(f.root,'one.stl'),'fixture')
  const h=testPaging(f)
  const page=await h.call('next')
  assert.equal(h.call('cancel').complete,false)
  assert.equal(h.call('ack',page.delivery).complete,false)
  assert.equal((await h.call('next')).complete,false)
  let r
  const f2=await fixture(()=>{r.call('revoke');return false});t.after(f2.close)
  await fs.writeFile(path.join(f2.root,'two.stl'),'fixture')
  r=testPaging(f2)
  const stopped=await r.call('next')
  assert.deepEqual(stopped,{items:[],delivery:null,complete:false,stopped:true})
})
