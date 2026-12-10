import { writeFileSync } from 'node:fs'
import Module from 'manifold-3d'
import { examples, scenicStl } from '../../src/geometry/scenicProps'
const api = await Module()
api.setup()
for (const spec of examples)
  writeFileSync(new URL('./'+spec.kind+'.stl',import.meta.url),new Uint8Array(scenicStl(api,spec)))
