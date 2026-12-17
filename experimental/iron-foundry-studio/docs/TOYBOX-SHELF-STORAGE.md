# Toybox: Shelf persistence and memory

The app opens the existing `iron-foundry-standalone` database at version 2.
There is no new database, filesystem scanner, upload or source-file write.
`sources[sha256]` owns the immutable original Blob. `shelf[sha256]` retains the
previous validated display proxy, exact bounds, facet count and provenance.
Imports commit those records and the new compact index in one transaction.
Byte-identical drops are one asset. Their encounter count is **not** a count
of distinct on-disk copies. Local source paths are hints, not handles; they
may be relative or unavailable. They are not part of `getAsset()` or scene
snapshots. Clearing application storage destroys the local library, not the
original files. A saved arrangement is not an STL backup.

## Index contract

* `revisions["toybox-v1:"+sha256]` stores a small header and local ToyboxMeta.
  It has no preview, STL bytes or scene geometry. Other revision namespaces
  (named tables, active and recovery, dense work) are separate.
* `getShelfIndex(hotHashes)` enumerates shelf keys and a bounded key range
  of header records. It reads display arrays for current placements only.
  Legacy profiles pay a one-time sequential scan of unindexed shelf entries,
  one array at a time, without reading originals. Existing local tags seed
  this record; an explicit empty tag list stays empty after a restart.
  Missing historical dates remain unknown, rather than fabricated as today.
* A zero-length array with `previewPending` is a **cold** entry. Use
  `getPreview(hash)` on demand, and retain only visible images, not all
  position arrays. Blank arrays without that flag indicate a broken preview.
  A damaged preview is detected when that preview is read, not by polling
  every offscreen asset. Rebuild checks the original before replacing it.
* `updateToybox` merges field patches in a serialized write transaction;
  category and tag corrections survive reclassification and project undo.
  Passing undefined clears an override. Last-use timestamps never move
  backward; the first import date is preserved. Refresh of a healthy proxy
  touches only the preview store, not the original or the metadata.
* `getShelf()` remains the original eager API for legacy consumers. It is
  deliberately **not** the startup path and does not hydrate local overrides.

## Reproduce

From the Studio folder, with Node 22.13+ and Playwright available, set
`CHROMIUM_PATH` to a Chromium executable and run:

    node tests/storage.test.mjs
    node tests/project_storage.test.mjs
    node tests/toybox_storage.test.mjs

The last suite exercises two writers, immutable bytes, restart, metadata
correction, legacy tag retention, bad and rebuilt previews, and a 2,048-row
synthetic benchmark. It counts geometry-store reads and measures only
header enumeration, **not** real STL ingestion, thumbnail generation,
desktop memory or graphics performance. It is not Windows release evidence.
