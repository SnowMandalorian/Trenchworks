// Local to the Shelf; never part of an STL, exchange catalog or saved project.
// Unknown dates stay unknown for pre-Toybox assets. An empty tags array is
// deliberate; missing overrides allow fresh auto-classification.
import type {VerifiedSource} from './toyboxSourceIdentity'
export type ToyboxMeta = {
  importedAt?: number
  lastUsedAt?: number
  sourcePath?: string
  sourceEntryIds?: string[]
  verifiedSources?: VerifiedSource[]
  category?: string
  tags?: string[]
  duplicateCount?: number
}
