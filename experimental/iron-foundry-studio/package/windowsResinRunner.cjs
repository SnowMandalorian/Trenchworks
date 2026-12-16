'use strict'
const fs = require('node:fs')
const fsp = require('node:fs/promises')
const path = require('node:path')
const { execFile, spawn } = require('node:child_process')
const { createHash } = require('node:crypto')
const { verifyConvertedResin, SHA } = require('./verifyConvertedResin.cjs')

const WORKER_SCRIPT = path.join(__dirname, 'resin2fdmWorker.py')
const TIMEOUT_MS = 180_000
const sha256 = buf => createHash('sha256').update(buf).digest('hex')

function runExec(cmd, args, timeout = 10_000) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout, windowsHide: true }, (err, stdout, stderr) => {
      if (err) return reject(err)
      resolve({ stdout: String(stdout || ''), stderr: String(stderr || '') })
    })
  })
}

async function findBlender() {
  const candidates = []
  for (const k of ['IFS_BLENDER_PATH', 'BLENDER_PATH']) {
    if (process.env[k]) candidates.push(process.env[k])
  }
  const pf = process.env.ProgramFiles || 'C:\\Program Files'
  const bfDir = path.join(pf, 'Blender Foundation')
  if (fs.existsSync(bfDir)) {
    for (const d of fs.readdirSync(bfDir).sort().reverse()) {
      candidates.push(path.join(bfDir, d, 'blender.exe'))
    }
  }
  candidates.push('D:\\blender.exe', 'C:\\blender\\blender.exe', 'blender.exe')

  for (const c of candidates) {
    try {
      if (c !== 'blender.exe' && !fs.existsSync(c)) continue
      const { stdout } = await runExec(c, ['--version'], 10_000)
      const m = /Blender\s+(\d+)\.(\d+)/i.exec(stdout)
      if (m && (Number(m[1]) > 4 || (Number(m[1]) === 4 && Number(m[2]) >= 2))) {
        return c
      }
    } catch {
      // try next candidate
    }
  }
  throw new Error('Blender 4.2+ was not found on this Windows machine. Install Blender or set BLENDER_PATH.')
}

async function tryExtractInnerZip(outerZipPath, destPath) {
  // Use PowerShell System.IO.Compression to extract inner v1.6.1 zip cleanly without external deps
  const ps = [
    'Add-Type -AssemblyName System.IO.Compression.FileSystem',
    `$z = [System.IO.Compression.ZipFile]::OpenRead('${outerZipPath.replace(/'/g, "''")}')`,
    `$e = $z.GetEntry('Resin2FDM Advanced/v1.6.1/Resin2FDM-Advanced-v1.6.1.zip')`,
    'if (-not $e) { $z.Dispose(); exit 2 }',
    `$fs = [System.IO.File]::Create('${destPath.replace(/'/g, "''")}')`,
    '$s = $e.Open(); $s.CopyTo($fs); $s.Close(); $fs.Close(); $z.Dispose()',
  ].join('; ')
  await runExec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], 20_000)
}

async function resolveProviderZip(app, dialog, getWindow) {
  const userData = app ? app.getPath('userData') : path.join(process.env.APPDATA || '.', 'IronFoundryStudio-Standalone-v1')
  const providersDir = path.join(userData, 'providers')
  const cachedZip = path.join(providersDir, 'Resin2FDM-Advanced-v1.6.1.zip')

  const checkFile = async file => {
    if (!file || !fs.existsSync(file)) return null
    const buf = await fsp.readFile(file)
    return sha256(buf) === SHA ? buf : null
  }

  const cached = await checkFile(cachedZip)
  if (cached) return cachedZip

  if (process.env.IFS_DISABLE_PROVIDER_AUTODISCOVERY !== '1') {
    if (process.env.IFS_RESIN2FDM_ZIP) {
      const envBuf = await checkFile(process.env.IFS_RESIN2FDM_ZIP)
      if (envBuf) {
        await fsp.mkdir(providersDir, { recursive: true })
        await fsp.writeFile(cachedZip, envBuf)
        return cachedZip
      }
    }
    const home = app ? app.getPath('home') : (process.env.USERPROFILE || '')
    const dlDir = path.join(home, 'Downloads')
    if (fs.existsSync(dlDir)) {
      const direct = await checkFile(path.join(dlDir, 'Resin2FDM-Advanced-v1.6.1.zip'))
      if (direct) {
        await fsp.mkdir(providersDir, { recursive: true })
        await fsp.writeFile(cachedZip, direct)
        return cachedZip
      }
      for (const name of fs.readdirSync(dlDir)) {
        if (/^Resin2FDM.*\.zip$/i.test(name)) {
          const outer = path.join(dlDir, name)
          const tmpExtract = cachedZip + '.tmp'
          try {
            await fsp.mkdir(providersDir, { recursive: true })
            await tryExtractInnerZip(outer, tmpExtract)
            const extracted = await checkFile(tmpExtract)
            if (extracted) {
              await fsp.rename(tmpExtract, cachedZip)
              return cachedZip
            }
          } catch {
            // ignore non-matching zips
          } finally {
            await fsp.rm(tmpExtract, { force: true }).catch(() => {})
          }
        }
      }
    }
  }

  if (!dialog) {
    throw new Error('Resin2FDM Advanced v1.6.1 ZIP was not found. Place Resin2FDM-Advanced-v1.6.1.zip in providers.')
  }
  const win = typeof getWindow === 'function' ? getWindow() : null
  const choice = await dialog.showOpenDialog(win || undefined, {
    title: 'Select your licensed Resin2FDM-Advanced-v1.6.1.zip',
    properties: ['openFile'],
    filters: [{ name: 'Resin2FDM Advanced ZIP', extensions: ['zip'] }],
  })
  if (choice.canceled || !choice.filePaths?.[0]) {
    throw new Error('Resin2FDM Advanced v1.6.1 is required for conversion. Setup was cancelled; nothing changed.')
  }
  const picked = choice.filePaths[0]
  let buf = await checkFile(picked)
  if (!buf) {
    const tmpExtract = cachedZip + '.tmp'
    try {
      await fsp.mkdir(providersDir, { recursive: true })
      await tryExtractInnerZip(picked, tmpExtract)
      buf = await checkFile(tmpExtract)
    } catch {
      buf = null
    } finally {
      await fsp.rm(tmpExtract, { force: true }).catch(() => {})
    }
  }
  if (!buf) {
    throw new Error('Selected file does not match the verified Resin2FDM Advanced v1.6.1 archive (SHA-256 mismatch).')
  }
  await fsp.mkdir(providersDir, { recursive: true })
  await fsp.writeFile(cachedZip, buf)
  return cachedZip
}

function killProcessTree(pid) {
  return new Promise(resolve => {
    if (!pid) return resolve()
    execFile('taskkill.exe', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, timeout: 10_000 }, () => resolve())
  })
}

function createWindowsResinRunner({ app, dialog, getWindow }) {
  return {
    async convert({ sourcePath, jobFolder, signal, onStage }) {
      if (signal?.aborted) throw new Error('Cancelled.')
      onStage?.('Checking Blender and Resin2FDM Advanced v1.6.1...')
      const blenderExe = await findBlender()
      if (signal?.aborted) throw new Error('Cancelled.')
      const providerZip = await resolveProviderZip(app, dialog, getWindow)
      if (signal?.aborted) throw new Error('Cancelled.')

      const outDir = path.join(jobFolder, 'output')
      const blCfg = path.join(jobFolder, 'bl_cfg')
      const blScripts = path.join(jobFolder, 'bl_scripts')
      const blExt = path.join(jobFolder, 'bl_ext')
      await Promise.all([
        fsp.mkdir(outDir, { recursive: true }),
        fsp.mkdir(blCfg, { recursive: true }),
        fsp.mkdir(blScripts, { recursive: true }),
        fsp.mkdir(blExt, { recursive: true }),
      ])

      const env = {
        ...process.env,
        BLENDER_USER_CONFIG: blCfg,
        BLENDER_USER_SCRIPTS: blScripts,
        BLENDER_USER_EXTENSIONS: blExt,
      }

      onStage?.('Running Resin2FDM tip analysis & local conversion...')
      await new Promise((resolve, reject) => {
        const proc = spawn(
          blenderExe,
          ['--background', '--factory-startup', '--python', WORKER_SCRIPT, '--', sourcePath, providerZip, outDir],
          { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
        )
        let settled = false
        let stderrTail = ''
        let lineBuf = ''
        const done = err => {
          if (settled) return
          settled = true
          clearTimeout(timer)
          signal?.removeEventListener('abort', onAbort)
          if (err) reject(err)
          else resolve()
        }
        const onAbort = async () => {
          await killProcessTree(proc.pid)
          done(new Error('Cancelled.'))
        }
        const timer = setTimeout(async () => {
          await killProcessTree(proc.pid)
          done(new Error('Conversion timed out. Nothing was saved.'))
        }, TIMEOUT_MS)
        if (signal) {
          if (signal.aborted) { void onAbort(); return }
          signal.addEventListener('abort', onAbort, { once: true })
        }
        proc.stdout.on('data', chunk => {
          lineBuf += chunk.toString('utf8')
          const lines = lineBuf.split(/\r?\n/)
          lineBuf = lines.pop() || ''
          for (const ln of lines) {
            if (ln.startsWith('STAGE:')) onStage?.(ln.slice(6).trim())
          }
        })
        proc.stderr.on('data', chunk => {
          stderrTail = (stderrTail + chunk.toString('utf8')).slice(-2000)
        })
        proc.on('error', err => done(err))
        proc.on('exit', code => {
          if (signal?.aborted) return done(new Error('Cancelled.'))
          if (code !== 0) {
            return done(new Error(stderrTail.trim() || `Blender conversion exited with code ${code}.`))
          }
          done()
        })
      })

      if (signal?.aborted) throw new Error('Cancelled.')
      onStage?.('Verifying geometry, miniature preservation, and 0.2 mm tip widths...')
      const [sourceBytes, miniatureBytes, supportsBytes, receiptRaw] = await Promise.all([
        fsp.readFile(sourcePath),
        fsp.readFile(path.join(outDir, 'miniature.stl')),
        fsp.readFile(path.join(outDir, 'supports.stl')),
        fsp.readFile(path.join(outDir, 'receipt.json'), 'utf8'),
      ])
      const receipt = JSON.parse(receiptRaw)
      const summary = verifyConvertedResin({ sourceBytes, miniatureBytes, supportsBytes, receipt })
      return { miniature: miniatureBytes, supports: supportsBytes, summary }
    },
  }
}

module.exports = { createWindowsResinRunner }
