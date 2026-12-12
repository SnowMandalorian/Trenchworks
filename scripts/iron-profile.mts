import { readFileSync, readdirSync } from 'node:fs'
import { decode, inspect } from '../src/foundry/mesh'
import { verifyStl } from '../src/geometry/binaryStl'
const samples = []
for (const dir of [
  'src/assets/siege-lines',
  'examples/siege-lines-corrections/generated',
  'node_modules/.tiles/stl',
]) {
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.stl'))) {
    global.gc?.()
    const bytes = Uint8Array.from(readFileSync(dir + '/' + file)).buffer,
      t = performance.now()
    const mesh = await decode(file, bytes),
      u = performance.now()
    const r = inspect(mesh).report,
      v = performance.now()
    let strict = true
    try {
      verifyStl(bytes)
    } catch {
      strict = false
    }
    samples.push({
      file,
      triangles: r.triangles,
      watertight: r.watertight,
      shells: r.shells,
      steep: r.steep,
      strict,
      decodeMs: Math.round(u - t),
      inspectMs: Math.round(v - u),
      meshBytes: r.bytes,
      processPeakMiB: Math.round(process.resourceUsage().maxRSS / 1024),
    })
  }
}
console.log(JSON.stringify(samples, null, 2))
