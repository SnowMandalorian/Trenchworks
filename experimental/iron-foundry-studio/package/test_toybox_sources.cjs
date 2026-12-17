'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs/promises')
const os=require('node:os')
const path=require('node:path')
const {createSourceFolders,mountSourceFolders}=require('./toyboxSources.cjs')

test('grant persistence; nested metadata only; range read, mutation and revocation',async t=>{
  const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'ifs-grant-'))
  t.after(()=>fs.rm(tmp,{recursive:true,force:true}))
  const root=path.join(tmp,'Models'), nested=path.join(root,'Tanks')
  await fs.mkdir(nested,{recursive:true})
  const src=path.join(nested,'Tank.STL')
  const original=Buffer.from('original source')
  await fs.writeFile(src,original)
  await fs.writeFile(path.join(tmp,'outside.stl'),'outside')
  if(process.platform!=='win32')await fs.symlink(path.join(tmp,'outside.stl'),path.join(nested,'malicious.stl'))
  const first=createSourceFolders(tmp)
  const grant=await first.add(root)
  assert.deepEqual(Object.keys(grant).sort(),['id','label'])
  const app=createSourceFolders(tmp)
  assert.deepEqual(await app.list(),[grant])
  const firstScan=await app.scan(grant.id)
  assert.equal(firstScan.items.length,1)
  assert.equal(firstScan.complete,true)
  const [row]=firstScan.items
  assert.equal(row.relativePath,'Tanks/Tank.STL')
  assert.deepEqual(firstScan,await app.scan(grant.id))
  assert.deepEqual(Buffer.from(await app.read(grant.id,row.id,2,4)),original.subarray(2,6))
  await assert.rejects(app.read(grant.id,'../outside.stl',0,3),/Invalid/)
  await assert.rejects(app.read(grant.id,row.id,0,1_048_577),/Invalid/)
  assert.deepEqual(await fs.readFile(src),original)
  await fs.writeFile(src,'modified longer')
  await assert.rejects(app.read(grant.id,row.id,0,1),/changed/)
  assert.notEqual((await app.scan(grant.id)).items[0].id,row.id)
  await app.forget(grant.id)
  await assert.rejects(app.scan(grant.id),/removed/)
  assert.deepEqual(await createSourceFolders(tmp).list(),[])
})

test('IPC guard requires matching trusted top frame',async()=>{
  const calls=new Map(), entry='ifs://studio/index.html'
  const frames={mainFrame:{url:entry}}
  mountSourceFolders({ipcMain:{handle:(k,v)=>calls.set(k,v)}, app:{getPath:()=>os.tmpdir()},
    dialog:{showOpenDialog:async()=>({canceled:true})},
    entry,getWindow:()=>({webContents:frames,isDestroyed:()=>false})})
  const choose=calls.get('ifs-source:choose')
  await assert.rejects(choose({sender:frames,senderFrame:{url:entry}}),/Only the Studio/)
  await assert.rejects(choose({sender:{},senderFrame:frames.mainFrame}),/Only the Studio/)
  assert.equal(await choose({sender:frames,senderFrame:frames.mainFrame}),null)
})
