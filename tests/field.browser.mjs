import assert from 'node:assert/strict'
import { readFile, mkdtemp, open, unlink, rmdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const url = new URL('src/field/index.html', process.env.TRENCHWORKS_URL || 'http://127.0.0.1:4298/')
assert(['127.0.0.1', 'localhost'].includes(url.hostname))
const b = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
const ctx = await b.newContext({ viewport: { width: 1500, height: 920 } })
const p = await ctx.newPage(),
  errors = []
p.setDefaultTimeout(30000)
p.on('pageerror', (e) => errors.push(e.message))
const button = (name) => p.getByRole('button', { name, exact: true })
const status = p.locator('footer span')
const ready = async () => {
  await button('Save').waitFor()
  await p.waitForFunction(() => !document.querySelector('header button').disabled)
}
const count = async (n) =>
  assert.match(await p.locator('.legend').innerText(), new RegExp('\\b' + n + ' placed'))
const file = 'examples/iron-foundry/ruin-and-pier.stl'
const original = await readFile(file)
const dense = p.getByLabel('Open dense STL', { exact: true })
const openDense = async (f) => {
  await dense.setInputFiles(f)
  await ready()
}
const download = async (name) => {
  const [d] = await Promise.all([p.waitForEvent('download'), button(name).click()])
  return readFile(await d.path())
}
const gesture = async (x1, y1, x2, y2) => {
  const a = await p.locator('.stage canvas').boundingBox()
  await p.mouse.move(a.x + a.width * x1, a.y + a.height * y1)
  await p.mouse.down()
  await p.mouse.move(a.x + a.width * x2, a.y + a.height * y2, { steps: 5 })
  await p.mouse.up()
}
try {
  await p.goto(url.href)
  await ready()
  await p.locator('.stage canvas').dispatchEvent('drop', {
    dataTransfer: await p.evaluateHandle(
      (bytes) => {
        const transfer = new DataTransfer()
        transfer.items.add(new File([new Uint8Array(bytes)], 'ruin.stl'))
        return transfer
      },
      [...original],
    ),
    clientX: 750,
    clientY: 470,
  })
  await ready()
  await count(1)
  await button('Top').click()
  await button('Draw a run').click()
  await gesture(0.25, 0.3, 0.72, 0.3)
  const total = parseInt((await p.locator('.legend').innerText()).match(/(\d+) placed/)[1])
  assert(total > 2)
  await p.keyboard.press('Control+z')
  await count(1)
  await p.keyboard.press('Control+y')
  await count(total)
  await button('Select all').click()
  await button('90°').click()
  const field = await download('Save .field')
  await button('Clear field').click()
  await count(0)
  await p
    .getByLabel('Open', { exact: true })
    .setInputFiles({ name: 'test.field', mimeType: 'application/octet-stream', buffer: field })
  await ready()
  await count(total)
  await p.reload()
  await ready()
  await count(total)
  await button('Select all').click()
  await button('Open selection in workshop').click()
  await p.locator('fieldset:enabled').waitFor()
  assert.equal(await p.locator('.instances button').count(), total)
  await p.goto(url.href)
  await ready()
  await button('Clear field').click()
  await p.getByLabel('Import STL / GLB').setInputFiles(file)
  await ready()
  await button('Cut or extract part').click()
  await p.locator('fieldset:enabled').waitFor()
  await p.getByLabel('Operation').selectOption('shell')
  await p.getByLabel('Copy name').fill('Recovered piece')
  await button('Save working copy').click()
  await p.locator('fieldset:enabled').waitFor()
  await button('Workspaces').click()
  await p.getByRole('link', { name: /Field Studio/ }).click()
  await ready()
  await count(1)
  await button('Select all').click()
  await button('Swap part').click()
  await p.locator('.card').filter({ hasText: 'Recovered piece' }).click()
  await ready()
  await count(1)
  assert.match(await p.locator('.right').innerText(), /Recovered piece/)
  await openDense(file)
  const hash = createHash('sha256').update(original).digest('hex')
  assert.match(await p.getByRole('dialog').innerText(), new RegExp(hash))
  assert.deepEqual(await download('Download original'), original)
  await button('Close').click()
  await openDense(file)
  await button('Close').click()
  await button('Dense').click()
  assert.equal(await p.locator('.cards button').count(), 1)
  // Inject a denied quota and a mid-transaction storage failure into the
  // isolated browser context. Avoid reliance on disk availability or CDP overrides.
  await p.evaluate(() => {
    navigator.storage.estimate = async () => ({ usage: 1, quota: 1 })
  })
  const large = Buffer.alloc(84 + 150000 * 50)
  large.writeUInt32LE(150000, 80)
  for (let i = 0; i < 150000; i++) original.copy(large, 84 + i * 50, 84, 134)
  await openDense({ name: 'quota.stl', mimeType: 'model/stl', buffer: large })
  console.log('Denied write:', await status.textContent())
  assert.match(await status.innerText(), /quota|aborted|space/i)
  await p.reload()
  await ready()
  await p.evaluate(() => {
    const add = IDBObjectStore.prototype.add
    IDBObjectStore.prototype.add = function (...args) {
      const request = add.apply(this, args)
      if (this.name === 'info') this.transaction.abort()
      return request
    }
  })
  await openDense({ name: 'abort.stl', mimeType: 'model/stl', buffer: large })
  assert.match(await status.innerText(), /abort/i)
  const counts = await p.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const r = indexedDB.open('IronFoundry-references-1')
        r.onsuccess = () => {
          const db = r.result
          const tx = db.transaction(['info', 'originals'])
          const keys = ['info', 'originals'].map((n) => tx.objectStore(n).count())
          tx.oncomplete = () => {
            db.close()
            resolve(keys.map((r) => r.result))
          }
          tx.onabort = () => reject(tx.error)
        }
      }),
  )
  assert.deepEqual(counts, [1, 1])

  await p.reload()
  await ready()
  await button('Dense').click()
  assert.equal(await p.locator('.cards button').count(), 1)
  await p.locator('.cards button').first().click()
  await ready()
  assert.deepEqual(await download('Download original'), original)
  await button('Save reduced working copy').click()
  await ready()
  await count(1)
  assert.match(await status.innerText(), /Reduced working copy/)
  if (process.env.FIELD_LIMIT_TEST) {
    const dir = await mkdtemp(join(tmpdir(), 'field-limit-'))
    const src = join(dir, 'five-million.stl')
    const f = await open(src, 'wx')
    const head = Buffer.alloc(84)
    head.writeUInt32LE(5000000, 80)
    const block = large.subarray(84, 84 + 50000 * 50)
    const hash = createHash('sha256').update(head)
    try {
      await f.writeFile(head)
      for (let i = 0; i < 100; i++) {
        await f.writeFile(block)
        hash.update(block)
      }
      await f.close()
      await dense.setInputFiles(src)
      await p.waitForFunction(() =>
        /Scanning.*[1-9][0-9]?%/.test(document.querySelector('footer').textContent),
      )
      await button('Cancel').click()
      await ready()
      assert.match(await status.textContent(), /Cancelled/)
      await p.waitForTimeout(250)
      assert.match(await status.textContent(), /Cancelled/)
      await button('Dense').click()
      assert.equal(await p.locator('.cards button').count(), 1)
      await openDense(src)
      const report = await p.getByRole('dialog').innerText()
      assert(
        report.includes('5,000,000') &&
          report.includes(hash.digest('hex')) &&
          report.includes('1 faces. Small details'),
      )
      console.log('PASS 5,000,000 facets and mid-read cancellation')
    } finally {
      await f.close()
      await unlink(src)
      await rmdir(dir)
    }
  }
  assert.deepEqual(errors, [])
  console.log('PASS field handoff, draw, portable archive, quota and dense isolation', total)
} catch (e) {
  console.log(errors, await status.textContent().catch(() => ''))
  throw e
} finally {
  await b.close()
}
