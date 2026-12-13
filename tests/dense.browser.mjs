import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdtemp, open, readFile, rmdir, stat, unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, basename } from 'node:path'
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const url = new URL(
  'src/foundry/index.html',
  process.env.TRENCHWORKS_URL || 'http://127.0.0.1:4306/',
)
assert(['localhost', '127.0.0.1'].includes(url.hostname))
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
const page = await browser.newPage({ viewport: { width: 1500, height: 970 }, locale: 'en-US' })
page.setDefaultTimeout(60000)
const errors = []
// Optional diagnostic sampling on the dedicated preview worker only. A sample
// covers JS heap in use and ArrayBuffer backing storage, not process RSS.
let workerPeak = 0,
  sequence = 0
if (process.env.DENSE_METRICS === '1') {
  const session = await browser.newBrowserCDPSession()
  session.on('Target.receivedMessageFromTarget', ({ message }) => {
    const { result } = JSON.parse(message)
    if (result?.usedSize)
      workerPeak = Math.max(workerPeak, result.usedSize + result.backingStorageSize)
  })
  page.on('worker', async (worker) => {
    if (!worker.url().includes('dense.worker')) return
    try {
      const { targetInfos } = await session.send('Target.getTargets')
      const target = targetInfos.find((t) => t.type === 'worker' && t.url === worker.url())
      if (!target) return
      const { sessionId } = await session.send('Target.attachToTarget', {
        targetId: target.targetId,
        flatten: false,
      })
      const timer = setInterval(
        () =>
          session
            .send('Target.sendMessageToTarget', {
              sessionId,
              message: JSON.stringify({ id: ++sequence, method: 'Runtime.getHeapUsage' }),
            })
            .catch(() => clearInterval(timer)),
        100,
      )
      worker.on('close', () => clearInterval(timer))
    } catch {
      /* short jobs can finish before the debugger attaches */
    }
  })
}

page.on('pageerror', (e) => errors.push(e.message))
const button = (name) => page.getByRole('button', { name, exact: true })
const dialog = page.getByRole('dialog', { name: 'Dense STL · Cut & crop' })
const file = 'examples/iron-foundry/ruin-and-pier.stl'
const fixture = await readFile(file)

async function choose(path) {
  const [picker] = await Promise.all([
    page.waitForEvent('filechooser'),
    button('Open Dense STL').click(),
  ])
  await picker.setFiles(path)
  await dialog.waitFor()
}
async function dismiss() {
  await button('Close').click()
  await dialog.waitFor({ state: 'detached' })
}
async function rejected(bytes, message) {
  await choose({ name: 'bad.stl', mimeType: 'model/stl', buffer: bytes })
  await dialog.getByRole('alert').waitFor()
  assert.match(await dialog.innerText(), message)
  assert.equal(await button('Save original').count(), 0)
  await dismiss()
}
async function compare(path, download) {
  assert.equal((await stat(download)).size, (await stat(path)).size)
  const hash = createHash('sha256'),
    source = await open(path, 'r')
  try {
    let offset = 0
    for await (const chunk of createReadStream(download)) {
      const expected = Buffer.alloc(chunk.length)
      const { bytesRead } = await source.read(expected, 0, expected.length, offset)
      assert.equal(bytesRead, chunk.length)
      assert.ok(chunk.equals(expected), 'Source mismatch in block starting at ' + offset)
      hash.update(chunk)
      offset += bytesRead
    }
    return hash.digest('hex')
  } finally {
    await source.close()
  }
}
async function verify(path, receipt) {
  workerPeak = 0
  const start = performance.now()
  await choose(path)
  await dialog.locator('.viewport canvas, [role="alert"]').first().waitFor()
  assert.equal(await dialog.getByRole('alert').count(), 0, await dialog.innerText())
  await page.evaluate(
    () =>
      new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
  )
  const ms = Math.round(performance.now() - start)
  const info = await dialog.innerText()
  assert.match(info, /Full-resolution edit|View only/i)
  assert.match(info, /Display only/)
  const buttons = (await dialog.getByRole('button').allTextContents()).map(t => t.trim())
  for (const label of ['Close', 'Save original', 'Place original in Field Studio ↗'])
    assert(buttons.includes(label))
  assert(!buttons.includes('Save working STL'))
  const previewFaces = Number(info.match(/(\d+) preview faces?/)[1])
  assert.ok(previewFaces > 0 && previewFaces <= 100000)
  if (receipt) {
    const { size, facets, bounds, sha256 } = receipt
    for (const text of [
      size.toLocaleString('en-US') + ' bytes',
      facets.toLocaleString('en-US') + ' facets',
      sha256,
      ...[bounds.low, bounds.high].map((v) => v.map((x) => Number(x.toPrecision(7))).join(' × ')),
    ])
      assert.ok(info.includes(text), text)
  }
  if (process.env.DENSE_METRICS === '1')
    console.log(
      'Worker sampled peak MiB',
      workerPeak ? (workerPeak / 1048576).toFixed(1) : 'unavailable',
    )
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    button('Save original').click(),
  ])
  assert.equal(download.suggestedFilename(), basename(path))
  const sha = await compare(path, await download.path())
  assert.ok(info.includes(sha))
  console.log(
    basename(path),
    ms,
    'ms',
    previewFaces,
    'preview faces, exact bytes and SHA-256 verified',
  )
  await dismiss()
}
async function cancelAndRetry(path, receipt) {
  await choose(path)
  await page.waitForFunction(() => {
    const el = document.querySelector('dialog progress')
    return el && el.value > 0 && el.value < 100
  })
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await dialog.waitFor({ state: 'detached' })
  await verify(path, receipt)
}
async function syntheticLimit() {
  const dir = await mkdtemp(join(tmpdir(), 'iron-dense-'))
  const name = join(dir, 'synthetic-limit.stl')
  const f = await open(name, 'wx')
  try {
    const header = Buffer.from(fixture.subarray(0, 84))
    header.writeUInt32LE(5000000, 80)
    await f.writeFile(header)
    const block = Buffer.alloc(50 * 10000)
    for (let i = 0; i < 10000; i++) fixture.copy(block, 50 * i, 84, 134)
    for (let i = 0; i < 500; i++) await f.writeFile(block)
    await f.close()
    await cancelAndRetry(name)
  } finally {
    await f.close()
    await unlink(name)
    await rmdir(dir)
  }
}
try {
  console.log(process.platform, process.arch, 'Chromium', browser.version())
  await page.goto(url.href)
  await page.locator('fieldset:enabled').waitFor()
  const prior = async () => page.locator('h2 em,.caption,.instances').allTextContents()
  const before = await prior()
  await rejected(fixture.subarray(0, -1), /length/)
  for (const value of [NaN, Infinity]) {
    const bad = Buffer.from(fixture)
    bad.writeFloatLE(value, bad.length - 6)
    await rejected(bad, /Non-finite vertex/)
  }
  await verify(file)
  if (process.env.DENSE_LIMIT_TEST === '1') await syntheticLimit()
  const dir = process.env.DENSE_FIXTURES
  if (dir) {
    const receipt = JSON.parse(await readFile(join(dir, 'expected.json'), 'utf8'))
    for (const name of [
      'terrainBlocks_trench_wall4',
      'terrainBlocks_trench_corner4',
      ...(receipt.some(r => r.name === 'sandbag4_round') ? ['sandbag4_round'] : []),
      'supplyCrate1',
    ]) {
      const row = receipt.find((r) => r.name === name)
      assert(row)
      const path = join(dir, name + '.stl')
      if (name === 'supplyCrate1') {
        await cancelAndRetry(path, row)
        if (process.env.DENSE_METRICS === '1') {
          await verify(path, row)
          await verify(path, row)
        }
      } else await verify(path, row)
    }
  }
  assert.deepEqual(await prior(), before)
  assert.deepEqual(errors, [])
  console.log('PASS dense inspection, original recovery and unchanged workshop')
} finally {
  await browser.close()
}
