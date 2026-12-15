'use strict'
// Run the extracted shell under matching Electron, not an installed profile.
// Simulate only the dirty renderer and the user's button choices; the native
// BrowserWindow close lifecycle, including will-prevent-unload, is real.
const { app, BrowserWindow, dialog } = require('electron')
const { mkdtempSync } = require('node:fs')
const path = require('node:path')
const target = path.resolve(process.argv.at(-1))
if (path.basename(target) !== 'main.cjs') throw Error('Pass extracted resources/app/main.cjs')
const root = mkdtempSync(path.join(require('node:os').tmpdir(), 'ifs-dirty-'))
for (const key of ['appData', 'userData', 'sessionData']) app.setPath(key, root)
function fail(reason) { console.error(reason); app.exit(1) }
dialog.showErrorBox = (title, msg) => fail(title + ': ' + msg)
const answers = [0, -1, 1]
let win
dialog.showMessageBoxSync = (owner, opts) => {
  if (owner !== win || !answers.length || opts.defaultId !== 0 || opts.cancelId !== 0 ||
      opts.buttons.join('|') !== 'Keep editing|Close without saving') {
    fail('Unexpected prompt or unsafe defaults')
    return 0
  }
  const answer = answers.shift()
  if (answer !== 1) setTimeout(() => {
    if (!win || win.isDestroyed()) return fail('Unapproved close')
    win.close()
  }, 100)
  return answer
}
setTimeout(() => fail('Timed out waiting for the dirty-close prompt'), 45000)
app.on('browser-window-created', (_, current) => {
  win = current
  win.on('closed', () => {
    if (answers.length) return fail('Dirty window closed without an explicit discard')
    console.log('PASS Electron close veto: kept editing on cancel/default; explicit discard closed')
    app.exit(0)
  })
  win.webContents.once('did-finish-load', async () => {
    try {
      await win.webContents.executeJavaScript(
        "window.addEventListener('beforeunload', e => {e.preventDefault(); e.returnValue = ''})", true)
      win.close()
    } catch (err) { fail(err.message) }
  })
})
require(target)
