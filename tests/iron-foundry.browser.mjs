import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { verifyStl } from '../src/geometry/binaryStl.ts'
import { unzipSync } from 'fflate'
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const url = new URL('src/foundry/index.html', process.env.TRENCHWORKS_URL || 'http://127.0.0.1:4286/')
assert(['localhost', '127.0.0.1'].includes(url.hostname))
const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
})
const ctx = await browser.newContext({ viewport: { width: 1560, height: 1024 }, acceptDownloads: true })
let p
const errors = []
async function open() {
  p = await ctx.newPage()
  p.setDefaultTimeout(30000)
  p.on('pageerror', (e) => errors.push(String(e)))
  await p.goto(url.href)
  await ready()
}
async function ready() {
  await p.locator('fieldset:enabled').waitFor()
  const status = await p.getByRole('status').textContent()
  console.log(status)
  assert.equal(await p.locator('footer.warn').count(), 0, status)
}
const button = (name) => p.getByRole('button', { name, exact: true })
async function click(name) {
  await button(name).click()
  await ready()
}
async function save(name) {
  const [download] = await Promise.all([p.waitForEvent('download'), click(name)])
  return readFile(await download.path())
}
const verify = (b, n = 1) => verifyStl(Uint8Array.from(b).buffer, n)
const root = 'examples/iron-foundry/'
try {
  await open()
  await p.locator('canvas').waitFor()
  if (process.env.IRON_SHOTS) await p.screenshot({ path: root + 'relay.png' })
  const fused = await save('Validate & download')
  assert.equal(verify(fused), 19872)
  for (const mode of ['separate', 'hybrid']) {
    await p.getByLabel('Export mode').selectOption(mode)
    const zip = unzipSync(await save('Validate & download'))
    const stls = Object.keys(zip).filter((k) => k.endsWith('.stl'))
    assert.equal(stls.length, mode === 'separate' ? 8 : 2)
    for (const k of stls) verify(zip[k], k.includes('props_') ? 7 : 1)
  }
  const input = []
  for (const file of [root + 'ruin-and-pier.stl', 'examples/scenic-props/cable-reel.stl']) {
    const buffer = await readFile(file)
    buffer.write('Browser batch')
    input.push({ name: 'Batch-' + file.split('/').pop(), mimeType: 'application/octet-stream', buffer })
  }
  await p.getByLabel('Import meshes').setInputFiles([...input, input[0]])
  await ready()
  assert.match(await p.getByRole('status').textContent(), /2 added · 1 duplicates/)
  assert.match(await p.locator('.metrics').innerText(), /2 shells/)
  if (process.env.IRON_SHOTS) await p.screenshot({ path: root + 'inspection.png' })
  for (const op of ['shell', 'cut', 'center', 'pose']) {
    await p.getByLabel('Operation').selectOption(op)
    if (op === 'cut') await p.getByLabel('Offset mm').fill('3.25')
    if (op === 'pose') {
      await p.getByLabel('Rotate Z').fill('180')
      for (const k of 'XYZ') await p.getByLabel('Scale ' + k).fill('0.91')
      await p.getByLabel('Copy name').fill('Recovered wall')
    }
    await click('Save working copy')
  }
  await p.close()
  await open()
  await p.locator('.entry').filter({ hasText: 'Recovered wall' }).click()
  await ready()
  await click('Use in scene')
  await click('Clear')
  await click('Place part')
  for (const [name, x, y] of [
    ['cable-reel.stl', -25, -42],
    ['kiln-stack.stl', 25, -42],
  ]) {
    await p.locator('.entry').filter({ hasText: name }).first().click()
    await ready()
    await click('Use in scene')
    await p.getByLabel('Position X').fill(String(x))
    await p.getByLabel('Position Y').fill(String(y))
    await click('Place part')
  }
  await click('Save scene')
  const three = await save('Validate & download')
  assert.ok(verify(three) > 1000)
  await p.close()
  await open()
  assert.equal(await p.locator('.instances button').count(), 3)
  assert.deepEqual(await save('Validate & download'), three)
  const archive = await save('Back up all')
  await click('Clear')
  await p
    .getByLabel('Open archive')
    .setInputFiles({ name: 'backup.iron', mimeType: 'application/octet-stream', buffer: archive })
  await ready()
  assert.deepEqual(await save('Validate & download'), three)
  await click('Clear')
  await p.getByLabel('Chassis').selectOption('free')
  await ready()
  await p.locator('.entry').filter({hasText:'Recovered wall'}).click()
  await ready()
  await click('Use in scene')
  await click('Place part')
  const wall=await save('Validate & download')
  assert.equal(verify(wall),1084)
  if(process.env.IRON_TILE){
    const start=performance.now()
    await p.getByLabel('Import meshes').setInputFiles(process.env.IRON_TILE)
    await ready()
    console.log('Large mesh import + display ms',Math.round(performance.now()-start))
    assert.equal(verify(await save('Validate & download')),187182)
  }
  assert.deepEqual(errors, [])
  console.log('PASS: batch, recovery, editing, re-open, chassis, exports and portable archive.')
} catch (e) {
  console.error(
    errors,
    await p
      .locator('body')
      .innerText()
      .catch(() => ''),
  )
  throw e
} finally {
  await browser.close()
}
