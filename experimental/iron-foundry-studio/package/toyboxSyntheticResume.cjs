'use strict'
// Cloud test-only inventory. No production mount accepts a synthetic capability.
// Fixtures and checkpoint are created together under a new local temporary root.
const fs=require('node:fs/promises')
const os=require('node:os')
const path=require('node:path')
const {createHash,randomUUID}=require('node:crypto')
const {spawn}=require('node:child_process')
const PAGE=768, MAX_NAMES=32_768, MAX_ROWS=32_768, MAX_DIRS=4096, MAX_CHECKPOINT=24*1024*1024
const capabilities=new WeakMap()
const digest=value=>createHash('sha256').update(value).digest('hex')
const samePath=(a,b)=>path.relative(a,b)===''
const stamp=s=>[s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs].join(':')
const order=(a,b)=>a<b?-1:a>b?1:0
async function listOrdinary(dir){
  const st=await fs.lstat(dir,{bigint:true})
  if(!st.isDirectory()||st.isSymbolicLink()||!samePath(await fs.realpath(dir),dir))
    throw Error('directory is missing, replaced or redirected')
  return stamp(st)
}
const safeRel=rel=>typeof rel==='string'&&(!rel||rel.split('/').every(n=>n&&n!=='.'&&n!=='..'&&!n.includes('\\')))
async function fixture(writerCrash){
  if(process.platform!=='linux')throw Error('The resumable fixture scanner is Linux-test-only.')
  const base=await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()),'ifs-synthetic-inventory-'))
  const root=path.join(base,'models'), checkpoint=path.join(base,'checkpoint.json')
  await fs.mkdir(root,{mode:0o700})
  const id=randomUUID(), rootIdentity=await fs.lstat(root,{bigint:true})
  const cap=Object.freeze({})
  capabilities.set(cap,{base,root,rootIdentity,checkpoint,id,writerCrash,running:false})
  return {cap,root,checkpoint,id,close:()=>fs.rm(base,{recursive:true,force:true})}
}
function makeBranch(cap){
  const f=capabilities.get(cap)
  if(!f)throw Error('Synthetic inventory requires a generated fixture capability.')
  const grant=Object.freeze({id:f.id,label:'Generated inventory fixture'})
  return {grant,scan:async()=>{
    if(f.running)throw Error('Another generated folder scan is running.')
    f.running=true
    try {return await scan(f)} finally {f.running=false}
  }}
}
async function listNames(dir){
  const h=await fs.opendir(dir), names=[]
  for await(const row of h){
    if(names.length>=MAX_NAMES)throw Error('directory too wide for fixture scan')
    names.push(row.name)
  }
  return names.sort(order)
}
async function durableWrite(f,state){
  const body=JSON.stringify(state)
  if(Buffer.byteLength(body)>MAX_CHECKPOINT)throw Error('Fixture checkpoint is too large; scan cannot complete.')
  const tmp=f.checkpoint+'.'+randomUUID()+'.tmp'
  try {
    if(await f.writerCrash?.()){
      // An actual separate process is killed after staging but before publishing.
      // The scanner never consumes a temporary file as a checkpoint.
      const worker=spawn(process.execPath,['-e',`
        const fs=require('node:fs');
        const file=fs.openSync(process.argv[1],'wx',0o600);
        const chunk=fs.readFileSync(0);
        fs.writeFileSync(file,chunk);
        fs.fsyncSync(file);
        fs.closeSync(file);
        process.kill(process.pid,'SIGKILL');
      `,tmp],{stdio:['pipe','ignore','ignore']})
      worker.stdin.on('error',()=>{})
      worker.stdin.end(body)
      const exit=await new Promise((resolve,reject)=>{
        worker.once('error',reject)
        worker.once('exit',(code,signal)=>resolve({code,signal}))
      })
      if(exit.signal!=='SIGKILL')throw Error('Synthetic checkpoint interruption did not occur.')
      throw Error('Synthetic checkpoint interrupted before commit.')
    }
    const handle=await fs.open(tmp,'wx',0o600)
    try {await handle.writeFile(body);await handle.sync()} finally {await handle.close()}
    await fs.rename(tmp,f.checkpoint)
    const parent=await fs.open(f.base,'r')
    try {await parent.sync()} finally {await parent.close()}
  } finally {await fs.unlink(tmp).catch(()=>{})}
}
async function scan(f){
  const initial={version:1,id:f.id,dirs:[{rel:'',cursor:'',stamp:null,done:false}],rows:[],skipped:0,checked:0,terminal:false}
  let s
  try {
    const st=await fs.lstat(f.checkpoint)
    if(!st.isFile()||st.size>MAX_CHECKPOINT)throw Error('Invalid fixture checkpoint.')
    s=JSON.parse(await fs.readFile(f.checkpoint,'utf8'))
    if(s?.version!==1||s.id!==f.id||!Array.isArray(s.dirs)||s.dirs.length>MAX_DIRS||
       !Array.isArray(s.rows)||s.rows.length>MAX_ROWS||!s.dirs.every(d=>d&&safeRel(d.rel)))
      throw Error('Invalid fixture checkpoint.')
  } catch(error){
    if(error.code!=='ENOENT')throw error
    s=initial
  }
  const snapshot=()=>({items:s.rows,complete:s.terminal&&s.skipped===0,skipped:s.skipped,resumable:!s.terminal})
  try {
    const root=await fs.lstat(f.root,{bigint:true})
    await listOrdinary(f.root)
    if(root.dev!==f.rootIdentity.dev||root.ino!==f.rootIdentity.ino)
      throw Error('generated root was replaced')
  } catch {
    if(!s.terminal||s.skipped===0){s.skipped++;s.terminal=true;await durableWrite(f,s)}
    return snapshot()
  }
  if(s.terminal){
    // A complete receipt names one generation. Do not imply the live tree is
    // still complete on a subsequent request without checking all its directories.
    if(s.skipped===0)for(const task of s.dirs)try{
      if(await listOrdinary(path.join(f.root,task.rel))!==task.stamp)throw Error('directory changed')
    }catch{s.skipped++}
    if(s.skipped)await durableWrite(f,s)
    return snapshot()
  }
  let left=PAGE
  while(left>0){
    const task=s.dirs.find(d=>!d.done)
    if(!task){
      if(s.checked>=s.dirs.length){s.terminal=true;break}
      const check=s.dirs[s.checked++]
      try {
        if(await listOrdinary(path.join(f.root,check.rel))!==check.stamp)throw Error('directory changed')
      }catch {s.skipped++}
      left--;continue
    }
    const dir=path.join(f.root,task.rel)
    try {
      const before=await listOrdinary(dir)
      if(task.stamp!==null&&task.stamp!==before)throw Error('directory changed')
      const all=await listNames(dir)
      const start=task.cursor?all.findIndex(name=>name===task.cursor)+1:0
      if(task.cursor&&start===0)throw Error('cursor changed')
      const page=all.slice(start,start+left)
      const dirs=[],rows=[]
      let skipped=0
      for(const name of page){
        const rel=task.rel?task.rel+'/'+name:name
        if(!safeRel(rel)){skipped++;continue}
        try {
          const stat=await fs.lstat(path.join(dir,name),{bigint:true})
          if(stat.isSymbolicLink()){skipped++;continue}
          if(stat.isDirectory()){dirs.push({rel,cursor:'',stamp:null,done:false});continue}
          if(!stat.isFile()||!/\.stl$/i.test(name))continue
          if(stat.size<1n||stat.size>268_435_456n){skipped++;continue}
          rows.push({id:digest(f.id+'\0'+rel+'\0'+stamp(stat)),
            sourceKey:digest(f.id+'\0'+rel),name,relativePath:rel,size:Number(stat.size),mtimeMs:Number(stat.mtimeMs)})
        }catch {skipped++}
      }
      if(await listOrdinary(dir)!==before)throw Error('directory changed')
      if(s.dirs.length+dirs.length>MAX_DIRS||s.rows.length+rows.length>MAX_ROWS)
        throw Error('fixture inventory bound reached')
      s.dirs.push(...dirs);s.rows.push(...rows);s.skipped+=skipped
      task.cursor=page.at(-1)??task.cursor
      task.stamp=before
      task.done=start+page.length===all.length
      left-=Math.max(page.length,1)
    }catch {
      s.skipped++;task.done=true
      left--
    }
  }
  await durableWrite(f,s)
  return snapshot()
}
module.exports={fixture,makeBranch}
