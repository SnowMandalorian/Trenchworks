'use strict'
const { app, BrowserWindow, dialog, ipcMain, Menu, protocol, session } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const { createHash } = require('node:crypto')

const name = 'Iron Foundry Studio'
const scheme = 'ifs'
const entry = 'ifs://studio/index.html'
const dir = path.join(__dirname, 'dist')
const manifest = new Map(Object.entries(require('./manifest.json')))
const policy = [
  "default-src 'none'", "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'", "img-src 'self' blob: data:",
  "font-src 'self' data:", "connect-src 'self' blob: data:",
  "worker-src 'self' blob:", "frame-ancestors 'none'", "base-uri 'none'", "form-action 'none'",
].join('; ')

async function serve(request) {
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.host !== 'studio' || url.username || url.password)
    return new Response(null, { status: 403 })
  const file = url.pathname.slice(1)
  // No URL-to-disk fallback: only exact, build-time-validated static names exist.
  const asset = manifest.get(file)
  if (!asset) return new Response(null, { status: 404 })
  const bytes = await fs.promises.readFile(path.join(dir, file))
  if (createHash('sha256').update(bytes).digest('hex') !== asset.hash)
    return new Response(null, { status: 500 })
  // Manifold 3.5.1's Embind glue generates invoker functions. Grant this only in
  // the isolated worker, never in HTML, UI modules, or the STL reader worker.
  const csp = /^assets\/(?:geometry\.worker|denseStudio\.worker)-[a-zA-Z0-9_-]+\.js$/.test(file)
    ? "default-src 'none'; script-src 'self' 'unsafe-eval'; connect-src 'self'"
    : policy
  return new Response(bytes, { headers: {
    'Content-Type': asset.type, 'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store', 'Content-Security-Policy': csp,
  } })
}

app.setName(name)
const userDataArg = process.argv.find(a => a.startsWith('--user-data-dir='))
const customProfile = userDataArg ? path.resolve(userDataArg.slice('--user-data-dir='.length)) : null
const profile = customProfile || path.join(app.getPath('appData'), 'IronFoundryStudio-Standalone-v1')
fs.mkdirSync(profile, { recursive: true })
app.setPath('userData', profile)
app.setPath('sessionData', profile)
app.commandLine.appendSwitch('disable-background-networking')
app.commandLine.appendSwitch('disable-component-update')
protocol.registerSchemesAsPrivileged([{
  scheme, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
}])

let studio
const qualifiedWindowsRunner = process.platform === 'win32' && process.env.GITHUB_ACTIONS !== 'true'
  ? require('./blenderResinRunner.cjs').createBlenderResinRunner({ app, dialog, getWindow: () => studio })
  : null
require('./advancedResinIpc.cjs').mountAdvancedResin({
  ipcMain, dialog, app, entry, getWindow: () => studio, qualifiedWindowsRunner,
})
require("./toyboxSources.cjs").mountSourceFolders({ipcMain,dialog,app,entry,getWindow:()=>studio})
async function open() {
  const ses = session.defaultSession
  ses.setPermissionRequestHandler((_wc, _p, respond) => respond(false))
  ses.setPermissionCheckHandler(() => false)
  ses.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*', 'file://*/*'] },
    (_details, callback) => callback({ cancel: true }))
  ses.protocol.handle(scheme, serve)
  Menu.setApplicationMenu(null)
  studio = new BrowserWindow({
    title: name, width: 1560, height: 970, minWidth: 1024, minHeight: 680,
    backgroundColor: '#181a1b', show: false,
    webPreferences: {
      preload: path.join(__dirname,'advancedResinPreload.cjs'),
      sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true,
      webviewTag: false, spellcheck: false, devTools: false,
    },
  })
  studio.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  studio.webContents.on('will-navigate', event => event.preventDefault())
  studio.webContents.on('will-redirect', event => event.preventDefault())
  // On Electron, preventDefault HERE overrides the renderer's unload veto.
  // Only an explicit discard may do that. Escape and closing the dialog keep editing.
  studio.webContents.on('will-prevent-unload', event => {
    const choice = dialog.showMessageBoxSync(studio, {
      type: 'warning', title: name, message: 'Your latest changes may not be saved.',
      detail: 'Keep editing to finish saving or retry a failed save.',
      buttons: ['Keep editing', 'Close without saving'], defaultId: 0, cancelId: 0, noLink: true,
    })
    if (choice === 1) event.preventDefault()
  })
  await studio.loadURL(entry)
  studio.maximize()
  studio.show()
}

if (process.platform === "win32" && !app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {
    if (!studio || studio.isDestroyed()) return
    if (studio.isMinimized()) studio.restore()
    studio.focus()
  })
  app.on('window-all-closed', () => app.quit())
  app.whenReady().then(open).catch(error => {
    dialog.showErrorBox(name, 'Studio could not start. Check the application files or reinstall Studio.\n' + error.message)
    app.quit()
  })
}
