import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import Module from 'manifold-3d'
// Use the same locked dependencies and an isolated copy of each committed source tree.
for (const rev of ['28ac242', 'fa7c80f', 'HEAD']) {
  const dir = 'dist/compare-' + rev
  mkdirSync(dir, { recursive: true })
  execFileSync('git', ['archive', '--format=tar', '-o', dir + '/source.tar', rev, 'src'])
  execFileSync('tar', ['-xf', dir + '/source.tar', '-C', dir])
  writeFileSync(dir + '/package.json', '{"type":"module"}')
  const api = await Module()
  api.setup()
  const load = (f: string) => import('../' + dir + '/src/geometry/' + f + '.ts')
  const { binaryStl } = await load('binaryStl'),
    { buildTile } = await load('buildTile'),
    { initialTile } = await load('profile')
  for (const shape of ['Straight', '90° Corner', 'T-Junction', 'No Man’s Land']) {
    const bytes = binaryStl(buildTile(api, { ...initialTile, shape, props: [] }))
    console.log(rev, shape, createHash('sha256').update(new Uint8Array(bytes)).digest('hex'))
  }
}
