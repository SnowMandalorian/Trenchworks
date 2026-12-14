import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { verifyPartSourceHashes } from '../geometryContract'

test('worker hash gate checks byte identity and refuses same-length corruption', async () => {
  const bytes = Uint8Array.of(1, 2, 3, 4).buffer
  const hash = createHash('sha256').update(new Uint8Array(bytes)).digest('hex')
  const source = {bytes, hash, position: [0, 0, 0] as [number, number, number], rotation: 0, scale: 1, mirror: false}
  await verifyPartSourceHashes([source, source])
  const corrupt = Uint8Array.of(1, 2, 3, 5).buffer
  await assert.rejects(verifyPartSourceHashes([source, {...source, bytes: corrupt}]), /checksum mismatch/)
  await assert.rejects(verifyPartSourceHashes([{...source, hash: undefined}]), /Missing saved original checksum/)
})
