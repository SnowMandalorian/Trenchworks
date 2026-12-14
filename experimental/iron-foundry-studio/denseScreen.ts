import { DENSE_BYTES, DENSE_FACES, type Reference } from './dense-kernel/dense'
import type { DenseOp, EditResult } from './dense-kernel/denseEdit'
import type { DenseAction, WorkingCopy } from './denseRun'

export function sourceOp(action: DenseAction, original: Reference): DenseOp {
  if (action.kind === 'cut' && (action.keep === 'above' || action.keep === 'below')) {
    return { kind: 'cut', plane: { axis: 2, mm: action.z, side: action.keep === 'above' ? 1 : -1 } }
  }
  if (action.kind === 'crop') {
    return { kind: 'crop',
      low: [original.low[0], original.low[1], action.z],
      high: [original.high[0], original.high[1], action.maxZ] }
  }
  throw new Error('Dense editing is limited to local Z cuts and crops.')
}

/** Additional conservative Studio gates, not a general proof of embeddedness or seam accuracy. */
export function workingCopy(original: Reference, edit: EditResult): WorkingCopy {
  const { input, output, steps } = edit.receipt
  const { meta } = edit.result
  if (edit.file.size > DENSE_BYTES || meta.facets > DENSE_FACES)
    throw new Error('Edited STL exceeds the Studio working copy limit.')
  if (input.shells - input.voids !== 1 || output.shells !== 1 || output.voids)
    throw new Error('Dense edits require one exterior and a single closed output without inner shells.')
  if (!(input.volumeMm3 > output.volumeMm3 && output.volumeMm3 > 0 && Number.isFinite(input.volumeMm3)))
    throw new Error('Could not verify a volume reduction.')
  if (input.hash !== original.hash || meta.hash !== output.hash || meta.hash === input.hash ||
      meta.degenerate || output.retained !== input.retained || output.retainedHash !== input.retainedHash ||
      meta.facets !== output.facets || edit.file.size !== 84 + 50 * meta.facets)
    throw new Error('The working copy did not pass retained-detail and digest checks.')
  if (!steps.length || steps.some(s => s.axis !== 2 || !s.capFaces || !s.loops ||
      !(s.capMm2 > 0 && Number.isFinite(s.capMm2)) || (s.side === 1 ? meta.low[2] : meta.high[2]) !== s.mm))
    throw new Error('Could not verify each cut plane and cap in the working copy.')
  for (const i of [0, 1, 2]) {
    if (!(meta.low[i] >= original.low[i] && meta.low[i] < meta.high[i] && meta.high[i] <= original.high[i]))
      throw new Error('Working copy bounds exceed the source.')
  }
  return { file: edit.file, facets: meta.facets, sha256: meta.hash, sourceSha256: original.hash,
    bounds: { min: meta.low, max: meta.high } }
}
