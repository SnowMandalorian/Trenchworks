'use strict'
// Windows synthetic integration test only. Never bundled with Studio.
const {app,BrowserWindow,ipcMain,protocol,session} = require('electron')
const {bindJob,auditOpen}=require('./host-result.cjs')
const flag='--ifs-test-staged-guard='
const stage=process.argv.find(s=>s.startsWith(flag))?.slice(flag.length)
if (process.platform !== 'win32' || process.arch !== 'x64' || !stage) {
  console.error('Windows dev qualification with staged Win64 synthetic guard only.')
  app.exit(2)
} else run(stage)

function run(stage) {
  const fs=require('node:fs')
  const fsp=require('node:fs/promises')
  const {spawn}=require('node:child_process')
  const path=require('node:path')
  const assert=require('node:assert/strict')
  const {createHash,randomBytes}=require('node:crypto')
  const {sourceA,sourceB}=require('./synthetic_pair.cjs')
  const legacy=path.join(__dirname,'..','native-bridge-dev')
  const hash=b=>createHash('sha256').update(b).digest('hex')
  const own = (base, name) => {
    const file=path.join(base,name)
    const real=fs.realpathSync.native(file)
    assert.equal(real.toLowerCase(),file.toLowerCase(),'File outside fixed path')
    assert(fs.lstatSync(file).isFile() && fs.lstatSync(file).nlink===1,'Not an ordinary unique file')
    return file
  }
  const approved=new Map([['A',sourceA],['B',sourceB]].map(([slot,bytes])=>[slot,{bytes,sha256:hash(bytes)}]))
  const expected='5e15be9ff820f62663844c57740c2746d7e472b1b36acacc8b2cc5b9fa30aba4'
  const stageDir=fs.realpathSync.native(stage)
  assert(path.isAbsolute(stage) && stage.toLowerCase()===stageDir.toLowerCase(),'Use canonical staging path')
  const scratch=fs.mkdtempSync(path.join(stageDir,'ifs-win-bridge-'))
  const profile=path.join(scratch,'profile')
  const job=path.join(scratch,'job')
  fs.mkdirSync(profile); fs.mkdirSync(job)
  const saveGuard=path.join(scratch,'save-guard')
  const saveOut=path.join(scratch,'save-out')
  const activeJob=randomBytes(16).toString('hex')
  const py=path.join(job,'py')
  const tmp=path.join(job,'tmp')
  fs.mkdirSync(py); fs.mkdirSync(tmp)
  for (const name of ['guard.exe','contact.exe','indexed.exe','synthetic.py','solve.py','coverage.py'])
    fs.copyFileSync(own(stageDir,name),path.join(job,name),fs.constants.COPYFILE_EXCL)
  const pySrc=path.join(stageDir,'py')
  assert.equal(fs.realpathSync.native(pySrc).toLowerCase(),pySrc.toLowerCase())
  const pyNames=fs.readdirSync(pySrc)
  assert(pyNames.length<60 && pyNames.includes('python.exe') && pyNames.includes('python314.zip'))
  for (const name of pyNames) {
    assert(/^[A-Za-z0-9._-]+$/.test(name))
    fs.copyFileSync(own(pySrc,name),path.join(py,name),fs.constants.COPYFILE_EXCL)
  }
  app.setPath('userData',profile)
  app.setPath('sessionData',profile)
  app.commandLine.appendSwitch('disable-background-networking')
  app.commandLine.appendSwitch('disable-component-update')
  const origin='ifspair://benchmark'
  const entry=origin+'/index.html'
  protocol.registerSchemesAsPrivileged([{scheme:'ifspair',privileges:{standard:true,secure:true,supportFetchAPI:true}}])
  let child, state='ready', gate, peak, closing=false, pending, stageCopy, activeLease
  const staged=new Map([...approved.keys()].map(slot=>[slot,Buffer.alloc(0)]))
  const bridge={
    start() {
      assert(state==='ready')
      state='upload'
      return {protocol:1,chunkBytes:1048576,slots:[...approved].map(([slot,{bytes}])=>({slot,bytes:bytes.length}))}
    },
    append(slot,offset,bytes) {
      assert(state==='upload' && approved.has(slot) && bytes instanceof ArrayBuffer && bytes.byteLength>0)
      const b=staged.get(slot)
      assert(offset===b.length && b.length+bytes.byteLength<=approved.get(slot).bytes.length)
      const c=Buffer.concat([b,Buffer.from(bytes)])
      staged.set(slot,c)
      return c.length
    },
    async execute() {
      assert(state==='upload')
      for (const [slot,b] of staged) {
        assert(hash(b)===approved.get(slot).sha256)
        fs.writeFileSync(path.join(job,'comparable_'+slot+'.stl'),b,{flag:'wx'})
      }
      staged.clear()
      state='solving'
      const exe=own(job,'guard.exe')
      const system=process.env.SystemRoot
      assert(system && path.isAbsolute(system))
      // guard.exe creates every worker inside a Job Object before resume.
      // This spawn opens only that exact launcher, with no arguments and no shell.
      const p=pending=new Promise((resolve,reject)=>{
        let stdout=''
        child=spawn(exe,[],{
          cwd:job, windowsHide:true, shell:false, detached:false, stdio:['ignore','pipe','ignore'],
          env:{SystemRoot:system,PATH:path.join(system,'System32'),TEMP:tmp,TMP:tmp},
        })
        child.stdout.on('data',bytes=>{
          stdout+=bytes.toString('utf8')
          if (stdout.length>2048) {state='stop'; child.kill('SIGKILL')}
        })
        child.once('error',reject)
        child.once('close',code=>resolve({code,stdout}))
      })
      const timer=setTimeout(()=>{ state='stop'; child?.kill('SIGKILL') },140000)
      let out
      try { out=await p }
      finally { clearTimeout(timer); child=undefined;pending=undefined }
      assert(state==='solving' && out.code===0)
      const lines=out.stdout.trim().split(/\r?\n/)
      assert.deepEqual(lines.length,2)
      assert(lines[0]==='CONTAINED_DESCENDANT_KILL_OK')
      const match=/^SYNTHETIC_JOB_PEAK_COMMIT_BYTES ([1-9][0-9]*)$/.exec(lines[1])
      assert(match)
      peak=Number(match[1])
      function checked(name,size) {
        const p=own(job,name)
        assert(fs.statSync(p).size<=size)
        return fs.readFileSync(p)
      }
      const data=JSON.parse(checked('synthetic.json',131072))
      assert(data.synthetic===true && data.embedded_windows_job===true && data.runtime==='3.14.11' &&
        data.count===23 && data.observed.faces===60 && data.observed.cavities===1 && data.observed.volume===5453.0625 &&
        data.cases.dimple.legacy_hits===7 && data.cases.dimple.new_rejected===true &&
        data.cases['identical retry SHA-256']===expected)
      for (const [slot,a] of approved) assert(hash(checked('comparable_'+slot+'.stl',a.bytes.length))===a.sha256)
      const file=await fsp.open(own(job,'working-review.stl'),'r')
      try {
        // Force multiple reads even in the tiny synthetic UI control.
        const receipt=await gate.hold(file,{kind:'research-working-copy',bytes:3084,
          faces:60,sha256:expected,printQualified:false},512)
        state='escrow'
        return receipt
      } finally { await file.close() }
    },
    async stop() {
      state='stop'
      gate?.revoke()
      if(activeLease) {
        try{fs.writeFileSync(path.join(saveGuard,'cancelled'),'revoked',{flag:'wx'})}
        catch{}
      }
      child?.kill('SIGKILL')  // guard's non-inheritable handle closes; no detached workers
      await pending?.catch(()=>{})
    },
  }
  // Native output stage is host-only. No new preload/renderer IPC, source
  // path, target path or lease token is accepted from Chromium.
  async function commitAuditedCopy(wc,frame,approvedReceipt,check) {
    assert(state==='escrow'&&!activeLease&&wc.mainFrame===frame&&frame.url===entry)
    check()
    assert(approvedReceipt.bytes===3084&&approvedReceipt.sha256===expected)
    for(const [slot,a] of approved)assert(hash(fs.readFileSync(own(job,'comparable_'+slot+'.stl')))===a.sha256)
    fs.mkdirSync(saveGuard);fs.mkdirSync(saveOut)
    const pySave=path.join(saveGuard,'py')
    const tempSave=path.join(saveGuard,'tmp')
    fs.mkdirSync(pySave);fs.mkdirSync(tempSave)
    for(const name of pyNames)fs.copyFileSync(own(py,name),path.join(pySave,name),fs.constants.COPYFILE_EXCL)
    // guard uses a fixed no-argument, synthetic.py entry. This is its second,
    // separately contained use. The same verified launcher binary is reused.
    fs.copyFileSync(own(job,'guard.exe'),path.join(saveGuard,'guard.exe'),fs.constants.COPYFILE_EXCL)
    fs.copyFileSync(own(__dirname,'guarded_ntfs_commit.py'),path.join(saveGuard,'synthetic.py'),fs.constants.COPYFILE_EXCL)
    fs.copyFileSync(own(__dirname,'ntfs_handle_test_backend.py'),path.join(saveGuard,'ntfs_handle_test_backend.py'),fs.constants.COPYFILE_EXCL)
    const issuedMs=Date.now(), expiresMs=issuedMs+30_000
    const frameDigest=hash(JSON.stringify([wc.id,frame.processId,frame.routingId,entry,gate.binding]))
    const lease={schema:'ifs/synthetic-win-save-token/1',job:activeJob,token:randomBytes(32).toString('hex'),
      frame:frameDigest,issuedMs,expiresMs,sha256:expected,bytes:3084,faces:60,
      sources:[...approved.values()].map(a=>a.sha256),printQualified:false}
    const binary=Buffer.from(JSON.stringify(lease),'utf8')
    const live=()=>!wc.isDestroyed()&&wc.mainFrame===frame&&frame.url===entry&&Date.now()<expiresMs
    assert(live())
    fs.writeFileSync(path.join(saveGuard,'lease.json'),binary,{flag:'wx'})
    activeLease=lease
    state='saving'
    const system=process.env.SystemRoot
    assert(system&&path.isAbsolute(system))
    const p=pending=new Promise((resolve,reject)=>{
      let stdout=''
      child=spawn(own(saveGuard,'guard.exe'),[],{
        cwd:saveGuard,windowsHide:true,shell:false,detached:false,stdio:['ignore','pipe','ignore'],
        env:{SystemRoot:system,PATH:path.join(system,'System32'),TEMP:tempSave,TMP:tempSave},
      })
      child.stdout.on('data',data=>{
        stdout+=data.toString('utf8')
        if(stdout.length>2048){state='stop';child.kill('SIGKILL')}
      })
      child.once('error',reject)
      child.once('close',code=>resolve({code,stdout}))
    })
    const timer=setTimeout(()=>{void bridge.stop().catch(()=>{})},Math.max(0,expiresMs-Date.now()))
    let guarded
    try{guarded=await p}
    finally{clearTimeout(timer);child=undefined;pending=undefined}
    assert(state==='saving'&&live()&&guarded.code===0)
    const lines=guarded.stdout.trim().split(/\r?\n/)
    assert(lines.length===2&&lines[0]==='CONTAINED_DESCENDANT_KILL_OK'&&
      /^SYNTHETIC_JOB_PEAK_COMMIT_BYTES [1-9][0-9]*$/.test(lines[1]))
    const log=own(saveGuard,'synthetic.json')
    assert(fs.statSync(log).size<=4096)
    const receipt=JSON.parse(fs.readFileSync(log,'utf8'))
    assert(receipt.schema==='ifs/synthetic-win-ntfs-proof/1'&&receipt.leaseProof===hash(binary)&&
      receipt.job===activeJob&&receipt.frame===frameDigest&&receipt.bytes===3084&&receipt.faces===60&&
      receipt.sha256===expected&&receipt.noReplace===true&&receipt.openHandle===true&&
      receipt.synthetic===true&&receipt.chooserTested===false&&receipt.printQualified===false)
    const descriptor=await fsp.open(own(saveOut,'Synthetic working copy.stl'),'r')
    let durable
    try { durable=await auditOpen(descriptor,approvedReceipt,check,512) }
    finally { await descriptor.close() }
    assert.deepEqual(fs.readdirSync(saveOut),['Synthetic working copy.stl'])
    assert.equal(fs.readFileSync(own(saveGuard,'used.token'),'utf8'),lease.token)
    activeLease=undefined
    state='saved-synthetic-only'
    return {bytes:durable.bytes,sha256:durable.sha256,fixtureDestination:true,openHandle:true,noReplace:true,
      verifiedLease:true,guardContained:true,chooserTested:false,printQualified:false}
  }
  let cleanup
  const close=()=>{
    if (!cleanup) cleanup=(async()=>{
      await bridge.stop()
      // Chromium may hold the profile open until app exit on Windows. The
      // owning PowerShell gate discards its whole private temp root after exit.
      for(const folder of [job,saveGuard,saveOut])
        await fsp.rm(folder,{recursive:true,force:true,maxRetries:8,retryDelay:100})
    })()
    return cleanup
  }
  app.on('before-quit',event=>{
    if (closing) return
    event.preventDefault()
    void close().then(()=>{closing=true;app.quit()}).catch(()=>app.exit(1))
  })
  app.whenReady().then(async()=>{
    const ses=session.fromPartition('win-synthetic')
    const served=new Set()
    ses.setPermissionRequestHandler((_wc,_p,reply)=>reply(false))
    ses.setPermissionCheckHandler(()=>false)
    ses.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*','ws://*/*','wss://*/*','file://*/*']},
      (_details,reply)=>reply({cancel:true}))
    ses.protocol.handle('ifspair',request=>{
      if (request.method!=='GET') return new Response(null,{status:403})
      const hdr={'Cache-Control':'no-store'}
      if (request.url===entry) return new Response(
        '<!doctype html><meta charset="utf-8"><title>Windows synthetic transport</title><script type="module" src="pair.js"></script>',
        {headers:{...hdr,'Content-Type':'text/html','Content-Security-Policy':
          "default-src 'none'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'"}})
      if (request.url===origin+'/pair.js') return new Response(fs.readFileSync(path.join(legacy,'pair_renderer.js')),
        {headers:{...hdr,'Content-Type':'text/javascript'}})
      for (const [slot,a] of approved) if (request.url===origin+'/part-'+slot && !served.has(slot)) {
        served.add(slot)
        return new Response(a.bytes,{headers:{...hdr,'Content-Type':'application/octet-stream'}})
      }
      return new Response(null,{status:404})
    })
    const make=()=>{
      const window=new BrowserWindow({show:false,webPreferences:{session:ses,
        sandbox:true,nodeIntegration:false,contextIsolation:true,webSecurity:true,devTools:false,webviewTag:false,
        preload:path.join(legacy,'preload.cjs'),
      }})
      window.webContents.setWindowOpenHandler(()=>({action:'deny'}))
      window.webContents.on('will-navigate',event=>event.preventDefault())
      window.webContents.on('will-redirect',event=>event.preventDefault())
      return window
    }
    const window=make()
    const wc=window.webContents
    wc.on('render-process-gone',()=>app.quit())
    wc.on('destroyed',()=>app.quit())
    for (const [method,argc] of [['start',0],['append',3],['execute',0],['stop',0]])
      ipcMain.handle('ifs-lab:'+method,(ev,...args)=>{
        assert(ev.sender===wc && ev.senderFrame && ev.senderFrame===wc.mainFrame &&
          ev.senderFrame.url===entry && args.length===argc,'Unauthorized qualification call')
        return bridge[method](...args)
      })
    const outsider=make()
    await outsider.loadURL(entry)
    await assert.rejects(outsider.webContents.executeJavaScript('ifsJoinLab.start()'))
    outsider.destroy()
    await window.loadURL(entry)
    const sealedFrame=wc.mainFrame
    // Fixed synthetic fixture. This is not a real Table scene.
    const scene={revision:1,parts:[...approved].map(([id,a])=>({
      id,sha256:a.sha256,position:[0,0,0],rotation:0,scale:1,mirror:false,
    }))}
    gate=bindJob({jobId:activeJob,readScene:()=>scene,isFrameCurrent:()=>
      !wc.isDestroyed()&&wc.mainFrame===sealedFrame&&sealedFrame.url===entry})
    wc.on('did-start-navigation',()=>void bridge.stop())
    stageCopy=await wc.executeJavaScript('window.runApprovedPair()')
    assert(stageCopy.outputBytes===3084 && stageCopy.result.sha256===expected && state==='escrow')
    assert(stageCopy.rendererResultBytes===0 && stageCopy.downloadChunks===0)
    const ntfs=await gate.consume((receipt,check)=>commitAuditedCopy(wc,sealedFrame,receipt,check))
    await assert.rejects(gate.consume(()=>assert.fail('replayed working copy')),/refused/)
    await close()
    assert([job,saveGuard,saveOut].every(folder=>!fs.existsSync(folder)))
    console.log(JSON.stringify({platform:process.platform,arch:process.arch,electron:process.versions.electron,
      ...stageCopy,controls:23,guardPeakCommitBytes:peak,guardDescendantKillProbe:true,jobScratchRemoved:true,ntfs}))
    console.log('WINDOWS_ELECTRON_JOB_CONTROL_TO_NTFS_PASS')
    closing=true
    app.quit()
  }).catch(async err=>{
    console.error(err)
    await close().catch(()=>{})
    app.exit(1)
  })
}
