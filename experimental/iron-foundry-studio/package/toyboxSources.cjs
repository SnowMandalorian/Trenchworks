'use strict'
const fs = require('node:fs/promises')
const { constants } = require('node:fs')
const path = require('node:path')
const { randomUUID, createHash } = require('node:crypto')

const maxItems = 10_000, maxEntries = 100_000, maxRoots = 24, maxRead = 1_048_576
const idValid = id => typeof id === 'string' && /^[a-f\d-]{36}$/.test(id)
const same = (a,b) => a.dev === b.dev && a.ino === b.ino
const version = st => [st.dev,st.ino,st.size,st.mtimeNs,st.ctimeNs].join(':')
const contained = (root, entry) => {
  const rel = path.relative(root,entry)
  return !!rel && rel !== '..' && !rel.startsWith('..'+path.sep) && !path.isAbsolute(rel)
}
const local = p => path.isAbsolute(p) && !(process.platform==='win32' && !/^[A-Za-z]:[\\/]/.test(p))

async function directory(p){
  const s=await fs.lstat(p,{bigint:true})
  if(s.isSymbolicLink() || !s.isDirectory()) throw Error('Choose an ordinary local folder.')
  return s
}

function createSourceFolders(profile, syntheticFixture, { fixturePagination = false } = {}) {
  // Only the synthetic test factory can mint a capability. Mount/IPC neither
  // pass one nor expose it; regular grants retain the existing scan path.
  const synthetic = syntheticFixture === undefined ? null :
    require('./toyboxSyntheticResume.cjs').makeBranch(syntheticFixture)
  if (fixturePagination && !synthetic) throw Error('Pagination requires a generated fixture.')
  const config = path.join(profile,'toybox-sources-v1.json')
  const grants=new Map(), caches=new Map()
  let state, mutation=Promise.resolve()
  const load=()=>state??=(async()=>{
    try {
      const stat=await fs.lstat(config)
      if(!stat.isFile() || stat.size>512_000) throw Error('Invalid folder registry.')
      const items=JSON.parse(await fs.readFile(config,'utf8'))
      if(!Array.isArray(items)||items.length>maxRoots) throw Error('Invalid folder registry.')
      for(const row of items) if(row && idValid(row.id) && typeof row.root==='string' && local(row.root) &&
          typeof row.dev==='string' && typeof row.ino==='string')
        grants.set(row.id,{...row,label:path.basename(row.root)||path.parse(row.root).root})
    } catch(e){ if(e.code!=='ENOENT') throw Error('Could not load saved source folders.') }
  })()
  const serialize=fn=>{
    const pending=mutation.then(fn)
    mutation=pending.catch(()=>{})
    return pending
  }
  const save=async rows=>{
    const tmp=config+'.'+randomUUID()
    try {
      await fs.writeFile(tmp,JSON.stringify([...rows.values()]),{flag:'wx',mode:0o600})
      await fs.rename(tmp,config)
    } finally { await fs.unlink(tmp).catch(()=>{}) }
  }
  const describe=({id,label})=>({id,label})
  async function validateRoot(grant){
    const real=await fs.realpath(grant.root)
    if(path.relative(real,grant.root)!=='')throw Error('This source folder moved. Remove and add it again.')
    const st=await directory(grant.root)
    if(grant.dev!==String(st.dev)||grant.ino!==String(st.ino))
      throw Error('This source folder was replaced. Remove and add it again.')
  }
  async function add(p){
    return serialize(async()=>{
      await load()
      if(typeof p!=='string' || !local(p)) throw Error('Choose a local or already-mirrored folder.')
      await directory(p)
      const root=await fs.realpath(p)
      if(!local(root))throw Error('Choose a local or already-mirrored folder.')
      const stat=await directory(root)
      const prior=[...grants.values()].find(g=>path.relative(g.root,root)===''&&String(stat.dev)===g.dev&&String(stat.ino)===g.ino)
      if(prior)return describe(prior)
      if(grants.size>=maxRoots) throw Error('Remove a source folder before adding another.')
      const grant={id:randomUUID(),root,label:path.basename(root)||path.parse(root).root,dev:String(stat.dev),ino:String(stat.ino)}
      await save(new Map([...grants,[grant.id,grant]]));grants.set(grant.id,grant)
      return describe(grant)
    })
  }
  async function get(id){
    await load()
    const row=idValid(id)&&grants.get(id)
    if(!row)throw Error('Source folder access was removed. Add the folder again.')
    return row
  }
  let scanning=false, reading=0
  async function scan(id){
    if(scanning)throw Error('Another source folder scan is running.')
    scanning=true
    try {
      if(synthetic?.grant.id===id)return await synthetic.scan()
      const grant=await get(id)
      await validateRoot(grant)
      const rows=new Map()
      let visited=0, skipped=0, complete=true
      async function walk(p,depth) {
        if(grants.get(id)!==grant)throw Error('Source folder access was removed.')
        if(depth>64){skipped++;complete=false;return}
        // A junction/reparse redirect within the same root is also rejected.
        try {
          const real=await fs.realpath(p)
          if(path.relative(real,p)!=='' || (depth && !contained(grant.root,real))){skipped++;complete=false;return}
          await directory(p)
          const dir=await fs.opendir(p)
          for await(const item of dir) {
            if(grants.get(id)!==grant)throw Error('Source folder access was removed.')
            if(visited>=maxEntries||rows.size>=maxItems){complete=false;return}
            visited++
            const full=path.join(p,item.name)
            if(item.isSymbolicLink()){skipped++;continue}
            if(item.isDirectory()){await walk(full,depth+1);continue}
            if(!item.isFile()||!/\.stl$/i.test(item.name))continue
            try {
              const real=await fs.realpath(full)
              if(path.relative(real,full)!=='' || !contained(grant.root,real)){skipped++;continue}
              const st=await fs.lstat(full,{bigint:true})
              // Match the asset-worker import byte limit.
              if(!st.isFile() || st.size<1n || st.size>268_435_456n){skipped++;continue}
              const relativePath=path.relative(grant.root,full).split(path.sep).join('/')
              const key=createHash('sha256').update(id+'\0'+relativePath+'\0'+version(st)).digest('hex')
              const sourceKey=createHash('sha256').update(id+'\0'+relativePath).digest('hex')
              rows.set(key,{full,st,public:{id:key,sourceKey,name:item.name,relativePath,size:Number(st.size),mtimeMs:Number(st.mtimeMs)}})
            } catch {skipped++;complete=false}
          }
        }catch {skipped++;complete=false}
      }
      await walk(grant.root,0)
      if(grants.get(id)!==grant)throw Error('Source folder access was removed.')
      await validateRoot(grant)
      caches.set(id,rows)
      return {items:[...rows.values()].map(row=>row.public),complete,skipped}
    } finally {scanning=false}
  }
  async function read(id,key,offset,length){
    if(typeof key!=='string'||! /^[a-f0-9]{64}$/.test(key)||!Number.isSafeInteger(offset)||offset<0||
       !Number.isSafeInteger(length)||length<1||length>maxRead) throw Error('Invalid model read request.')
    if(reading>=2)throw Error('Finish the current model read first.')
    reading++
    try {
      const grant=await get(id)
      const row=caches.get(id)?.get(key)
      if(!row || offset+length>row.public.size)throw Error('Model is not available. Scan the source folder again.')
      await validateRoot(grant)
      const real=await fs.realpath(row.full)
      if(path.relative(real,row.full)!==''||!contained(grant.root,real))throw Error('Model is outside the source folder.')
      const pre=await fs.lstat(real,{bigint:true})
      if(!pre.isFile()||version(pre)!==version(row.st))throw Error('Model changed. Scan the source folder again.')
      const handle=await fs.open(real,constants.O_RDONLY|(constants.O_NOFOLLOW||0)|(constants.O_NONBLOCK||0))
      try {
        const before=await handle.stat({bigint:true})
        if(!before.isFile()||!same(before,pre)||version(before)!==version(row.st))throw Error('Model changed. Scan the source folder again.')
        const buffer=new Uint8Array(length)
        const got=await handle.read(buffer,0,length,offset)
        if(got.bytesRead!==length||version(await handle.stat({bigint:true}))!==version(row.st)||
           version(await fs.lstat(real,{bigint:true}))!==version(row.st)||grants.get(id)!==grant)
          throw Error('Model changed. Scan the source folder again.')
        return buffer
      } finally {await handle.close()}
    } finally {reading--}
  }
  return {
    add, scan, read,
    ...(fixturePagination ? {
      scanPage: async (id, offset = 0, limit = 500) => {
        if(id !== synthetic.grant.id)throw Error('Pagination requires the generated fixture grant.')
        if(!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(limit)||limit<1||limit>768)
          throw Error('Invalid synthetic page.')
        const result=await scan(id)
        if(offset>result.items.length && result.skipped===0)throw Error("Invalid synthetic page offset.")
        const items=result.items.slice(offset,offset+limit)
        const consumed=offset+items.length
        const more=consumed<result.items.length
        return {items, next:more||result.resumable?consumed:null,
          complete:result.complete&&!more, skipped:result.skipped}
      },
      revokeFixtureGrant: id => {
        if(id !== synthetic.grant.id)throw Error('Unknown generated fixture grant.')
        synthetic.revoke()
      },
    } : {}),
    list:async()=>{await load();return [...grants.values()].map(describe)},
    forget:id=>serialize(async()=>{
      const g=await get(id)
      const next=new Map(grants);next.delete(g.id)
      await save(next);grants.delete(g.id);caches.delete(g.id)
    }),
  }
}

function mountSourceFolders({ipcMain,dialog,app,entry,getWindow}){
  const folders=createSourceFolders(app.getPath('userData'))
  let choosing=false
  const calls={
    choose:async(win)=>{
      if(choosing)return null
      choosing=true
      try {
        const r=await dialog.showOpenDialog(win,{title:'Add a local model folder',properties:['openDirectory','dontAddToRecent']})
        return r.canceled||!r.filePaths[0] ? null : folders.add(r.filePaths[0])
      } finally {choosing=false}
    },
    list:()=>folders.list(),
    scan:(_win,id)=>folders.scan(id),
    read:(_win,...args)=>folders.read(...args),
    forget:(_win,id)=>folders.forget(id),
  }
  for(const [name,fn] of Object.entries(calls)) ipcMain.handle('ifs-source:'+name,async(e,...args)=>{
    const win=getWindow()
    if(!win||win.isDestroyed()||e.sender!==win.webContents||
       !e.senderFrame||e.senderFrame!==win.webContents.mainFrame||e.senderFrame.url!==entry)
      throw Error('Only the Studio window can access source folders.')
    try { return await fn(win,...args) }
    catch(e){
      if(e?.code)throw Error('Could not access these local models. Check the folder and scan again.')
      throw e
    }
  })
}
module.exports={createSourceFolders,mountSourceFolders}
