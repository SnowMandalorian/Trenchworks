'use strict'
const fs = require('node:fs')
const fsp = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { createHash } = require('node:crypto')
const { execFile, spawn } = require('node:child_process')

const JOB_TIMEOUT_MS = 180_000
const ADVANCED_SHA="38fe1528957f273bb86a6da70bbd440aa7ee8f4558b4b31276bf8acfb00624b3"

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

function isAdvancedAddonDir(dir) {
  try {
    return (
      fs.existsSync(path.join(dir, 'scripting.py')) &&
      fs.existsSync(path.join(dir, 'operators', 'tip_detection_ops.py'))
    )
  } catch {
    return false
  }
}

async function listZipEntries(zipPath) {
  return new Promise((resolve, reject) => {
    const py = process.env.IFS_PYTHON || 'python'
    execFile(
      py,
      ['-c', 'import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); print("\\n".join(z.namelist()))', zipPath],
      { timeout: 15_000 },
      (err, stdout) => {
        if (!err && stdout) return resolve(stdout.split(/\r?\n/).filter(Boolean))
        // Fallback: PowerShell ZipFile
        execFile(
          'powershell.exe',
          [
            '-NoProfile',
            '-Command',
            `Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::OpenRead('${zipPath.replace(/'/g, "''")}').Entries.FullName`,
          ],
          { timeout: 15_000 },
          (err2, stdout2) => {
            if (err2) return reject(err2)
            resolve(stdout2.split(/\r?\n/).filter(Boolean))
          }
        )
      }
    )
  })
}

async function extractAddonFromZip(zipPath, destAddonsDir) {
  const st = await fsp.stat(zipPath)
  if(st.size!==158631||sha256(await fsp.readFile(zipPath))!==ADVANCED_SHA) throw new Error("Expected the authorized Advanced 1.6.1 ZIP. Nothing changed.")
  const entries = await listZipEntries(zipPath)
  const marker = entries.find((e) => /(?:^|\/)scripting\.py$/i.test(e))
  if (!marker) {
    throw new Error('The selected archive does not contain Resin2FDM Advanced (missing scripting.py).')
  }
  const hasTips = entries.some((e) => /(?:^|\/)operators\/tip_detection_ops\.py$/i.test(e))
  if (!hasTips) {
    throw new Error('Resin2FDM Lite is not supported for Advanced conversion. Select Resin2FDM-Advanced-*.zip.')
  }
  const prefix = marker.slice(0, marker.length - 'scripting.py'.length)
  await fsp.mkdir(destAddonsDir, { recursive: true })
  const tmpExtract = path.join(destAddonsDir, '_extract_tmp')
  await fsp.mkdir(tmpExtract, { recursive: true })
  await new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        `$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::ExtractToDirectory('${zipPath.replace(/'/g, "''")}', '${tmpExtract.replace(/'/g, "''")}')`,
      ],
      { timeout: 60_000, windowsHide: true },
      (err) => (err ? reject(err) : resolve())
    )
  })
  const extractedAddon = prefix ? path.join(tmpExtract, prefix) : tmpExtract
  const targetAddon = path.join(destAddonsDir, 'Resin2FDM')
  if (!isAdvancedAddonDir(extractedAddon)) {
    throw new Error('Extracted archive did not contain a valid Resin2FDM Advanced folder.')
  }
  await fsp.cp(extractedAddon, targetAddon, { recursive: true })
  await fsp.rm(tmpExtract, { recursive: true, force: true })
}

function findBlenderExecutable() {
  const candidates = []
  if (process.env.IFS_BLENDER) candidates.push(process.env.IFS_BLENDER)
  if (process.env.BLENDER) candidates.push(process.env.BLENDER)
  candidates.push('D:\\blender.exe')
  const pf = process.env['ProgramFiles'] || 'C:\\Program Files'
  const bfDir = path.join(pf, 'Blender Foundation')
  try {
    if (fs.existsSync(bfDir)) {
      const dirs = fs.readdirSync(bfDir).sort().reverse()
      for (const d of dirs) candidates.push(path.join(bfDir, d, 'blender.exe'))
    }
  } catch {}
  for (const c of candidates) {
    if (c && fs.existsSync(c)) return c
  }
  return null
}

function findInstalledAdvancedAddon() {
  if (process.env.IFS_DISABLE_PROVIDER_AUTODISCOVERY === '1') return null
  const appData = process.env.APPDATA || ''
  const root = path.join(appData, 'Blender Foundation', 'Blender')
  if (!fs.existsSync(root)) return null
  try {
    const versions = fs.readdirSync(root).sort().reverse()
    for (const ver of versions) {
      const candidates = [
        path.join(root, ver, 'scripts', 'addons', 'Resin2FDM'),
        path.join(root, ver, 'extensions', 'user_default', 'Resin2FDM'),
      ]
      for (const c of candidates) {
        if (isAdvancedAddonDir(c)) return { kind: 'dir', path: c }
      }
    }
  } catch {}
  return null
}

function killProcessTree(pid) {
  if (!pid) return
  if (process.platform === 'win32') {
    execFile('taskkill', ['/PID', String(pid), '/T', '/F'], () => {})
  } else {
    try { process.kill(-pid, 'SIGKILL') } catch {}
  }
}

function createBlenderResinRunner({ app, dialog, getWindow }) {
  const adapterScript = path.join(__dirname, 'resin2fdmAdapter.py')
  const storePath = () => path.join(app.getPath('userData'), 'resin2fdm-provider.json')

  function readSavedProvider() {
    if (process.env.IFS_DISABLE_PROVIDER_AUTODISCOVERY === '1') return null
    try {
      const data = JSON.parse(fs.readFileSync(storePath(), 'utf8'))
      if (data.kind === 'zip' && fs.existsSync(data.path)) return data
      if (data.kind === 'dir' && isAdvancedAddonDir(data.path)) return data
    } catch {}
    return null
  }

  function resolveProvider() {
    const saved = readSavedProvider()
    if (saved) return saved
    if (process.env.IFS_DISABLE_PROVIDER_AUTODISCOVERY !== '1') {
      if (process.env.IFS_RESIN2FDM_ZIP && fs.existsSync(process.env.IFS_RESIN2FDM_ZIP)) {
        return { kind: 'zip', path: process.env.IFS_RESIN2FDM_ZIP }
      }
      const bundled = path.join(__dirname, 'vendor', 'Resin2FDM-Advanced-v1.6.1.zip')
      if (fs.existsSync(bundled)) {
        return { kind: 'zip', path: bundled }
      }
    }
    return findInstalledAdvancedAddon()
  }

  async function chooseProvider() {
    const existing = resolveProvider()
    if (existing) return true
    const win = getWindow()
    const res = await dialog.showOpenDialog(win, {
      title: 'Select Resin2FDM Advanced 1.6.1 ZIP',
      properties: ['openFile'],
      filters: [{ name: 'Resin2FDM Advanced Archive', extensions: ['zip'] }],
    })
    if (res.canceled || !res.filePaths?.[0]) return false
    const chosen = res.filePaths[0]
    const entries = await listZipEntries(chosen)
    const hasScripting = entries.some((e) => /(?:^|\/)scripting\.py$/i.test(e))
    const hasTips = entries.some((e) => /(?:^|\/)operators\/tip_detection_ops\.py$/i.test(e))
    if (!hasScripting || !hasTips) {
      throw new Error('Selected ZIP is not Resin2FDM Advanced (Resin2FDM Lite is not supported).')
    }
    await fsp.mkdir(path.dirname(storePath()), { recursive: true })
    await fsp.writeFile(storePath(), JSON.stringify({ kind: 'zip', path: chosen }, null, 2), 'utf8')
    return true
  }

  async function runAdapter(mode, sourceBytes, expectedHash, configObj, onStage, signal) {
    if (!(sourceBytes instanceof Uint8Array) || sourceBytes.byteLength < 134) {
      throw new Error('A valid binary STL is required.')
    }
    const actualHash = sha256(sourceBytes)
    if (expectedHash && actualHash !== expectedHash) {
      throw new Error('Source STL checksum mismatch. Nothing changed.')
    }
    const blender = findBlenderExecutable()
    if (!blender) {
      throw new Error('Blender 4.2 or newer was not found on this computer. Install Blender or set IFS_BLENDER.')
    }
    const provider = resolveProvider()
    if (!provider) {
      throw new Error('Licensed Resin2FDM Advanced addon was not found. Choose your local Resin2FDM-Advanced-*.zip first.')
    }

    const stageDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ifs-r2fdm-'))
    const envRoot = path.join(stageDir, 'blender_env')
    const addonsDir = path.join(envRoot, 'scripts', 'addons')
    const outDir = path.join(stageDir, 'out')
    const sourcePath = path.join(stageDir, 'source.stl')
    const configPath = path.join(stageDir, 'config.json')
    try {
      await fsp.mkdir(path.join(envRoot, 'config'), { recursive: true })
      await fsp.mkdir(path.join(envRoot, 'extensions'), { recursive: true })
      await fsp.mkdir(path.join(envRoot, 'datafiles'), { recursive: true })
      await fsp.mkdir(outDir, { recursive: true })
      await fsp.writeFile(sourcePath, sourceBytes)
      await fsp.writeFile(configPath, JSON.stringify(configObj || {}), 'utf8')

      if (provider.kind === 'zip') {
        onStage?.('Preparing isolated Resin2FDM Advanced environment.')
        await extractAddonFromZip(provider.path, addonsDir)
      } else {
        await fsp.mkdir(addonsDir, { recursive: true })
        await fsp.cp(provider.path, path.join(addonsDir, 'Resin2FDM'), { recursive: true })
      }
      if (signal?.aborted) throw new Error('Cancelled.')

      const args = [
        '--background',
        '--factory-startup',
        '--disable-autoexec',
        '--python-exit-code', '7',
        '--python', adapterScript,
        '--',
        '--mode', mode,
        '--source', sourcePath,
        '--out', outDir,
        '--config', configPath,
      ]

      await new Promise((resolve, reject) => {
        const child = spawn(blender, args, {
          windowsHide: true,
          env: {
            ...process.env,
            BLENDER_USER_CONFIG: path.join(envRoot, 'config'),
            BLENDER_USER_SCRIPTS: path.join(envRoot, 'scripts'),
            BLENDER_USER_EXTENSIONS: path.join(envRoot, 'extensions'),
            BLENDER_USER_DATAFILES: path.join(envRoot, 'datafiles'),
          },
        })

        let stderr = ''
        let stdoutTail = ''
        let buf = ''
        let settled = false
        const done = (err) => {
          if (settled) return
          settled = true
          clearTimeout(timer)
          signal?.removeEventListener('abort', onAbort)
          if (err) reject(err)
          else resolve()
        }
        const onAbort = () => {
          killProcessTree(child.pid)
          done(new Error('Cancelled.'))
        }
        const timer = setTimeout(() => {
          killProcessTree(child.pid)
          done(new Error('Blender Resin2FDM conversion timed out after 180 seconds.'))
        }, JOB_TIMEOUT_MS)

        if (signal?.aborted) {
          onAbort()
          return
        }
        signal?.addEventListener('abort', onAbort, { once: true })

        child.stdout.on('data', (chunk) => {
          const text = chunk.toString('utf8')
          stdoutTail = (stdoutTail + text).slice(-4096)
          buf += text
          const lines = buf.split(/\r?\n/)
          buf = lines.pop() || ''
          for (const line of lines) {
            if (line.startsWith('[STAGE] ')) {
              onStage?.(line.slice(8).trim())
            }
          }
        })
        child.stderr.on('data', (chunk) => {
          stderr = (stderr + chunk.toString('utf8')).slice(-4096)
        })
        child.on('error', (err) => done(err))
        child.on('close', (code) => {
          if (code === 0) return done()
          const codeName=stdoutTail.match(/\[IFS_ERROR\] ([a-z-]+)/)?.[1]
          const reason={
            'fused-input':'This STL has no separate support parts. Choose an already-supported STL with separate parts.',
            classification:'The miniature and support selections could not be confirmed. Reopen the preview and check both colors.',
            'preserve-miniature':'Repair would change the miniature. No conversion was saved.',
          }[codeName]
          done(new Error(reason||'Blender could not complete conversion. Check the original STL and verify the Blender and Advanced versions. Nothing was saved.'))
        })
      })

      if (mode === 'inspect') {
        const raw = await fsp.readFile(path.join(outDir, 'inspect.json'), 'utf8')
        return JSON.parse(raw)
      }
      const [miniBytes, supBytes, receiptRaw] = await Promise.all([
        fsp.readFile(path.join(outDir, 'miniature.stl')),
        fsp.readFile(path.join(outDir, 'supports.stl')),
        fsp.readFile(path.join(outDir, 'receipt.json'), 'utf8'),
      ])
      const receipt = JSON.parse(receiptRaw)
      if (signal?.aborted) throw new Error("Cancelled.")
      if (receipt.miniatureSHA256!==sha256(miniBytes)||receipt.supportsSHA256!==sha256(supBytes)) throw new Error("Converted STL checksum mismatch. Nothing was saved.")
      if (receipt.sourceSHA256 !== actualHash) {
        throw new Error('Converted output source checksum mismatch.')
      }
      return {
        miniature: new Uint8Array(miniBytes),
        supports: new Uint8Array(supBytes),
        summary: {
          miniatureFaces: receipt.miniatureFaces,
          supportsFaces: receipt.supportsFaces,
          tipsFaces: receipt.tipsFaces,
          partCount: receipt.partCount,
          addon: receipt.addon,
        },
      }
    } finally {
      await fsp.rm(stageDir, { recursive: true, force: true }).catch(() => {})
    }
  }

  return {
    available: () => Boolean(findBlenderExecutable()),
    hasProvider: () => Boolean(resolveProvider()),
    choose: chooseProvider,
    inspect: (bytes, hash, opts, onStage, signal) => runAdapter('inspect', bytes, hash, opts, onStage, signal),
    convert: (bytes, hash, opts, onStage, signal) => runAdapter('convert', bytes, hash, opts, onStage, signal),
  }
}

module.exports = {
  createBlenderResinRunner,
  isAdvancedAddonDir,
  findBlenderExecutable,
}
