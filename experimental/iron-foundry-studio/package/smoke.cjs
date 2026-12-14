'use strict'
// Developer-only. Launches the packaged main entry with a disposable profile.
// No command-line testing switches, injected code or automation bridge ship in the ZIP.
const { app, dialog } = require('electron')
const { mkdtempSync } = require('node:fs')
const { tmpdir } = require('node:os')
const path = require('node:path')
const target = path.resolve(process.argv.at(-1))
if (path.basename(target) !== 'main.cjs') throw Error('Pass the extracted resources/app/main.cjs')
const profile = mkdtempSync(path.join(tmpdir(), 'ifs-smoke-'))
for (const property of ['appData', 'userData', 'sessionData']) app.setPath(property, profile)

async function exercise() {
  const by = id => document.getElementById(id)
  async function wait(label, ready) {
    for (let i=0; i<150; i++) {
      if (ready()) return
      await new Promise(resolve => setTimeout(resolve, 50))
    }
    throw Error(label + ': ' + by('status')?.textContent + ' / ' + by('save')?.textContent)
  }
  await wait('workspace', () => by('stl') && !by('stl').disabled)
  if (!isSecureContext || !crypto.subtle || typeof require !== 'undefined' ||
      !document.querySelector('#table canvas') || document.querySelector('#assets article'))
    throw Error('Expected an isolated secure workspace with WebGL and no assets')
  // Four outward-oriented faces, 10 mm high. Never touches the user's files.
  const data = new DataView(new ArrayBuffer(84 + 4 * 50))
  data.setUint32(80, 4, true)
  const vertices = [[0,0,0], [10,0,0], [0,10,0], [0,0,10]]
  const faces = [[0,2,1], [0,1,3], [0,3,2], [1,2,3]]
  faces.forEach((face, i) => face.flatMap(v => vertices[v]).forEach((n,j) =>
    data.setFloat32(96 + 50*i + 4*j, n, true)))
  const transfer = new DataTransfer()
  transfer.items.add(new File([data.buffer], 'smoke.stl'))
  by('stl').files = transfer.files
  by('stl').dispatchEvent(new Event('change'))
  await wait('asset worker', () => document.querySelector('#assets article button'))
  document.querySelector('#assets article button:last-child').click()
  await wait('save', () => by('save').textContent.includes('Saved') && by('count').textContent === '1 piece')
  by('kind').value = 'cut'
  by('kind').dispatchEvent(new Event('change'))
  by('height').value = '5'
  by('keep').value = 'below'
  by('preview').click()
  await wait('geometry worker', () => !by('result').hidden)
  const summary = by('status').textContent
  by('export').click()
  return summary
}

function fail(message) { console.error(message); app.exit(1) }
dialog.showErrorBox = (title, message) => fail(title + ': ' + message)
setTimeout(() => fail('Smoke test timed out'), 35000)
app.on('web-contents-created', (_event, contents) => {
  contents.on('console-message', event => { if (event.level === 'error') console.warn(event.message) })
  contents.session.on('will-download', (event, item) => {
    const name = item.getFilename()
    const size = item.getTotalBytes()
    event.preventDefault()
    if (!name.endsWith('.stl') || size <= 84) return fail('Missing binary STL download')
    console.log('PASS: STL download event (intercepted before save):', name, size)
    app.exit(0)
  })
  contents.once('did-finish-load', async () => {
    if (contents.getURL() !== 'ifs://studio/index.html') return fail('Incorrect origin')
    try { console.log(await contents.executeJavaScript('(' + exercise.toString() + ')()')) }
    catch (error) { fail(error.message) }
  })
})
require(target)
