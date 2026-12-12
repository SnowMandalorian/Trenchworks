import { createServer } from 'vite'
import { writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const browser = await chromium.launch()
const server = await createServer({
  server: { host: '127.0.0.1', port: 4287, strictPort: true, open: false },
  logLevel: 'error',
})
try {
  await server.listen()
  const page = await browser.newPage()
  await page.goto('http://127.0.0.1:4287/examples/iron-foundry/relay.scene.json')
  const result = await page.evaluate(async () => {
    const { openLibrary, ingest, Search, MeshCache } = await import('/src/foundry/library.ts')
    const { decode } = await import('/src/foundry/mesh.ts')
    const name = 'benchmark-' + crypto.randomUUID(),
      lib = await openLibrary(name)
    const sources = await Promise.all(
      [
        'industrial-scenery/kiln-stack',
        'scenic-props/cable-reel',
        'iron-foundry/salvaged-wall',
        'orchard-cargo/orchard-skid',
        'scenic-props/survey-cairn',
      ].map(async (f) => [f, await (await fetch('/examples/' + f + '.stl')).arrayBuffer()]),
    )
    const results = []
    const now = () => performance.now()
    const measure = async (fn) => {
      const durations = []
      for (let i = 0; i < 7; i++) {
        const t = now()
        await fn()
        durations.push(now() - t)
      }
      return +durations.sort((a, b) => a - b)[3].toFixed(3)
    }
    try {
      let prev = 0
      for (const n of [100, 500, 1000]) {
        const entries = []
        for (let i = prev; i < n; i++) {
          const [name, src] = sources[i % sources.length],
            bytes = src.slice(0)
          new DataView(bytes).setUint32(0, i, true)
          const blob = new Blob([bytes])
          const { asset } = await ingest(name + '.stl', blob, {
            title: name + ' ' + i,
            collections: ['Depot ' + (i % 12)],
            tags: ['workshop', 'print-test'],
          })
          entries.push({ blob, asset })
        }
        await lib.add(entries)
        prev = n
        const rows = await lib.list()
        if (rows.length !== n) throw Error('Missing entries')
        const index = new Search(rows)
        const listMs = await measure(() => lib.list()),
          indexMs = await measure(() => new Search(rows))
        const search100Ms = await measure(() => {
          for (let j = 0; j < 100; j++) index.find('workshop ' + (j % 10))
        })
        const cache = new MeshCache()
        const load = async (a) =>
          cache.get(a.id) ?? (await decode(a.file, await (await lib.file(a)).arrayBuffer()))
        const sample = sources.map(([name]) => rows.find((r) => r.file === name + '.stl'))
        const load5Ms = await measure(async () => {
          for (const a of sample) await load(a)
        })
        for (const a of sample) cache.put(a.id, await load(a))
        const cached500Ms = await measure(async () => {
          for (let i = 0; i < 100; i++) for (const a of sample) await load(a)
        })
        results.push({
          n,
          listMs,
          indexMs,
          search100Ms,
          load5Ms,
          cached500Ms,
          sampleBytes: sample.reduce((s, a) => s + a.size, 0),
        })
      }
      const row = (await lib.list())[0]
      await new Promise((resolve) => {
        const tx = lib.db.transaction('files', 'readwrite')
        tx.objectStore('files').delete(row.hash)
        tx.oncomplete = resolve
      })
      try {
        await lib.file(row)
        throw Error('Did not detect missing data')
      } catch (e) {
        if (!String(e).includes('Missing or corrupt')) throw e
      }
      return results
    } finally {
      lib.db.close()
      indexedDB.deleteDatabase(name)
    }
  })
  assert.equal(result.length, 3)
  console.log(result)
  if (process.env.IRON_METRICS)
    await writeFile(
      'examples/iron-foundry/catalog.json',
      JSON.stringify({ chromium: browser.version(), medians: result }, null, 2),
    )
} finally {
  await server.close()
  await browser.close()
}
