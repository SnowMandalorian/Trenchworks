import type { Master } from './bake'
import type { Recipe } from './model'

export function qualify(file: Blob, hash: string, signal: AbortSignal) {
  return new Promise<{ strict: boolean; topology?: boolean; reason?: string }>(
    (resolve, reject) => {
      signal.throwIfAborted()
      const worker = new Worker(new URL('./gate.worker.ts', import.meta.url), { type: 'module' })
      const finish = () => {
        worker.terminate()
        signal.removeEventListener('abort', stop)
        clearTimeout(timer)
      }
      const stop = () => {
        finish()
        reject(Error('Validation stopped.'))
      }
      const timer = setTimeout(stop, 90000)
      signal.addEventListener('abort', stop, { once: true })
      worker.onerror = stop
      worker.onmessage = ({ data }) => {
        finish()
        if (data.error) reject(Error(data.error))
        else resolve(data)
      }
      worker.postMessage({ file, hash })
    },
  )
}

export async function processOriginal(
  master: Master,
  pose: Recipe,
  form: FormData,
  signal: AbortSignal,
  say: (s: string) => void,
  checkTool: (hash: string) => void,
) {
  const op = String(form.get('operation'))
  const vector = (key: string) => ['X', 'Y', 'Z'].map((axis) => Number(form.get(key + axis)))
  const tool = form.get('operand') as File | null
  const boolean = ['union', 'subtract', 'intersect'].includes(op)
  if (boolean && !tool?.size) throw Error('Choose a binary STL operand in world coordinates.')
  if (master.file.size + (boolean ? tool!.size : 0) > 60 * 1024 ** 2)
    throw Error('Native jobs allow 60 MiB combined. Use Bake one STL for larger transforms.')
  const operations: object[] = [...pose.operations]
  if (op === 'component') operations.unshift({ op, index: Number(form.get('index')) })
  if (op === 'cut') operations.push({ op, normal: vector('normal'), point: vector('point') })
  if (op === 'crop') operations.push({ op, min: vector('min'), max: vector('max') })
  if (boolean) {
    const bytes = await tool!.arrayBuffer()
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
    const toolSha256 = Array.from(digest, (n) => n.toString(16).padStart(2, '0')).join('')
    checkTool(toolSha256)
    operations.push({
      op,
      toolSha256,
    })
  }
  const job = { ...pose, operations }
  const id = crypto.randomUUID()
  const headers = { 'X-Colossus': '1' }
  signal.throwIfAborted()
  const cancel = () =>
    void fetch('/cancel/' + id, { method: 'POST', headers, keepalive: true }).catch(() => {})
  signal.addEventListener('abort', cancel, { once: true })
  const start = Date.now()
  const timer = setInterval(
    () =>
      say(
        'Iron Foundry · verifying and processing originals · ' +
          Math.floor((Date.now() - start) / 1000) +
          ' s',
      ),
    1000,
  )
  try {
    say('Sending originals to the local Windows worker…')
    const response = await fetch('/run/' + id, {
      method: 'POST',
      signal,
      body: new Blob(boolean ? [master.file, tool!] : [master.file]),
      headers: {
        ...headers,
        'X-Source-Bytes': String(master.file.size),
        'X-Recipe': JSON.stringify(job),
      },
    })
    if (response.status === 409) throw Error('Another job is running. Retry after it finishes.')
    if (response.status === 422) throw Error(await response.text())
    if (!response.ok || !response.headers.has('X-Receipt'))
      throw Error('Launch Start-Colossus.cmd to enable native editing.')
    const receipt = JSON.parse(response.headers.get('X-Receipt')!)
    if (receipt.source.sha256 !== pose.sourceSha256 || !receipt.topologyChecked)
      throw Error('Invalid source receipt.')
    return { output: await response.blob(), receipt }
  } finally {
    clearInterval(timer)
    signal.removeEventListener('abort', cancel)
  }
}
