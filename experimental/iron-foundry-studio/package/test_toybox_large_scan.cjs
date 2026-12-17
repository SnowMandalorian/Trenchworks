'use strict'
// Usage: node --expose-gc experimental/iron-foundry-studio/package/test_toybox_large_scan.cjs /path/to/checkout [private synthetic output directory]
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { performance, monitorEventLoopDelay } = require('node:perf_hooks')
const { createHash } = require('node:crypto')
const rootRepo = path.resolve(process.argv[2] || '.')
const artifactDir = process.argv[3] && path.resolve(process.argv[3])
const { createSourceFolders } = require(path.join(rootRepo, 'experimental/iron-foundry-studio/package/toyboxSources.cjs'))
const mib = n => Math.round(n / 1048576 * 10) / 10
const round = x => Math.round(x * 10) / 10
const hash = data => createHash('sha256').update(data).digest('hex')
// Closed axis-aligned 12-triangle blank calibration box, no licensed geometry.
const mesh = Buffer.alloc(684)
mesh.writeUInt32LE(12,80)
const v=[[0,0,0],[12,0,0],[12,10,0],[0,10,0],[0,0,10],[12,0,10],[12,10,10],[0,10,10]]
const faces=[[0,2,1],[0,3,2],[4,5,6],[4,6,7],[0,1,5],[0,5,4],[1,2,6],[1,6,5],[2,3,7],[2,7,6],[3,0,4],[3,4,7]]
for (const [i, f] of faces.entries()) for (const [j,n] of f.entries())
  for (const [k,c] of v[n].entries()) mesh.writeFloatLE(c, 84+i*50+12+j*12+k*4)
async function run() {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(),'toybox-synthetic-scan-'))
  const source = path.join(tmp,'Fixtures'), profile = path.join(tmp,'Profile'), restricted=path.join(source,'Denied')
  const orig = fs.open, origReadFile = fs.readFile
  let opens = 0, readFiles = 0, reads = 0, sourceBytes = 0
  try {
    await fs.mkdir(profile)
    for (let g=0; g<100; g++) {
      const folder=path.join(source, 'Kit-'+String(g).padStart(3,'0'),g%2?'Ruins':'Trenches')
      await fs.mkdir(folder,{recursive:true})
      for (let start=0;start<110;start+=22) await Promise.all(Array.from({length:22},(_,k) => {
        const i=start+k
        const name=i<94 ? (i===1?'Broken':'Corner')+' '+String(i).padStart(2,'0')+(i%3===0?'.STL':'.stl')
          : 'junk '+i+['.txt','.jpg','.zip','.stl.tmp'][i%4]
        return fs.writeFile(path.join(folder,name), i===1?'invalid STL payload':i<94?mesh:'junk')
      }))
    }
    await fs.mkdir(restricted); await fs.writeFile(path.join(restricted,'Hidden.stl'),mesh)
    await fs.writeFile(path.join(source,'Empty.stl'),'')
    const oversize = path.join(source,'Over-limit.stl')
    await fs.writeFile(oversize,''); await fs.truncate(oversize,268_435_457)
    if (process.platform==='linux') {
      assert.notEqual(process.getuid(),0,'run Linux failure benchmark unprivileged')
      await fs.symlink(path.join(restricted,'Hidden.stl'),path.join(source,'Linked.stl'))
      await fs.chmod(restricted,0)
    }
    // Instrument the actual module boundary; registry JSON access is not STL access.
    const inSource = f => typeof f==='string' && f.startsWith(source+path.sep)
    fs.open = async (file,...args) => {
      const tracked=inSource(file)
      if(tracked) opens++
      const handle=await orig(file,...args)
      if(tracked){
        const read=handle.read.bind(handle)
        handle.read=async (...p)=>{
          const result=await read(...p); reads++; sourceBytes+=result.bytesRead
          return result
        }
      }
      return handle
    }
    fs.readFile = async (file,...args) => {
      const buf=await origReadFile(file,...args)
      if(inSource(file)){readFiles++;sourceBytes+=Buffer.byteLength(buf)}
      return buf
    }
    const folders=createSourceFolders(profile), grant=await folders.add(source)
    async function sampleScan(){
      global.gc?.()
      const before = process.memoryUsage(), clock=performance.now()
      let peakRss=before.rss, peakHeap=before.heapUsed
      const delay=monitorEventLoopDelay({resolution:10}); delay.enable()
      const timer=setInterval(()=>{
        const m=process.memoryUsage()
        peakRss=Math.max(peakRss,m.rss); peakHeap=Math.max(peakHeap,m.heapUsed)
      },10)
      try{
        const data=await folders.scan(grant.id), end=process.memoryUsage()
        const ms=round(performance.now()-clock)
        assert.deepEqual({opens,reads,readFiles,sourceBytes},{opens:0,reads:0,readFiles:0,sourceBytes:0})
        return {data,ms,rssStartMiB:mib(before.rss),rssPeakMiB:mib(Math.max(peakRss,end.rss)),
          heapStartMiB:mib(before.heapUsed),heapPeakMiB:mib(Math.max(peakHeap,end.heapUsed)),
          eventLoopP99Ms:round(delay.percentile(99)/1e6),resultJsonMiB:mib(Buffer.byteLength(JSON.stringify(data)))}
      } finally {clearInterval(timer);delay.disable()}
    }
    const cold=await sampleScan(), repeat=await sampleScan()
    assert.deepEqual(repeat.data,cold.data)
    assert.equal(cold.data.items.length,process.platform==='linux'?9400:9401)
    if(process.platform==='linux'){ assert.equal(cold.data.skipped,4);assert.equal(cold.data.complete,false) }
    const target=cold.data.items.find(x=>x.relativePath==='Kit-063/Ruins/Corner 92.stl')
    assert(target)
    // A second library shape verifies a hard cap before any known omissions are trusted.
    for(let i=0;i<10;i++){
      const folder=path.join(source,'Stress-'+i)
      await fs.mkdir(folder)
      await Promise.all(Array.from({length:100},(_,j)=>fs.writeFile(path.join(folder,'Cap '+j+'.stl'),mesh)))
    }
    const capped=await sampleScan()
    assert.equal(capped.data.items.length,10_000)
    assert.equal(capped.data.complete,false)
    // Use the actual range read after an explicit user-like sample request.
    const ready=await folders.scan(grant.id)
    const actual=ready.items.find(x=>x.id===target.id)
    assert(actual,'requested sample fell outside partial listing')
    const bytes=await folders.read(grant.id,actual.id,0,actual.size)
    assert.equal(hash(bytes),hash(mesh))
    assert.deepEqual({opens,reads,readFiles,sourceBytes},{opens:1,reads:1,readFiles:0,sourceBytes:684})
    const nativeSample={opens,reads,readFiles,sourceBytes}
    const targetPath=path.join(source,actual.relativePath)
    assert.equal(hash(await origReadFile(targetPath)),hash(mesh))
    await fs.writeFile(targetPath,Buffer.concat([mesh,Buffer.from([1])]))
    await assert.rejects(folders.read(grant.id,actual.id,0,1),/changed/)
    await folders.forget(grant.id)
    await assert.rejects(folders.scan(grant.id),/removed/)
    await assert.rejects(folders.read(grant.id,actual.id,0,1),/removed/)
    assert.deepEqual({opens,reads,readFiles,sourceBytes},nativeSample)
    if(artifactDir){
      await fs.mkdir(artifactDir,{recursive:true})
      await fs.writeFile(path.join(artifactDir,'rows.json'),JSON.stringify({scan:cold.data,mesh:[...mesh],target:target.name}))
    }
    const summary=({data,...m})=>({...m,items:data.items.length,complete:data.complete,skipped:data.skipped})
    console.log(JSON.stringify({node:process.version,platform:process.platform,filesystem:'disposable cloud /tmp',
      cold:summary(cold),repeat:summary(repeat),capped:summary(capped),fixtureFilesBelowCap:11000+(process.platform==='linux'?4:3),
      fixtureFilesCapStress:12000+(process.platform==='linux'?4:3),scanModelReads:0,nativeSample,staleAndRevoked:'refused with no additional payload open',
      sourcePreservedBeforeDeliberateControlMutation:true}))
  } finally {
    fs.open=orig;fs.readFile=origReadFile
    await fs.chmod(restricted,0o700).catch(()=>{})
    await fs.rm(tmp,{recursive:true,force:true})
  }
}
run().catch(e=>{console.error(e);process.exitCode=1})
