# Synthetic resumable inventory through the native scan entry
**Pass, generated fixtures only; not a production scanner.** The existing `createSourceFolders().scan(id)` service can now dispatch to an isolated Linux test route when passed an opaque capability minted in-process by a test factory. The factory creates a fresh temporary tree and cannot accept a root. Electron mount and its IPC methods never receive or expose that capability. Normal or forged grants cannot activate it; fixture IDs cannot be used to read models. The renderer is unchanged, and the app retains its existing 10,000-per-root limit.

Reproduce from the Studio directory as an ordinary Linux user: `node --test package/test_toybox_source_resume.cjs package/test_toybox_sources.cjs`. A metadata-only 27,000-file generated tree yields exactly 25,650 eligible paths. Each bounded advance commits an atomic cursor/row receipt; two separate writer processes are intentionally killed after staging and before commit. New service instances reuse the committed receipt. Changed directories, links, denied subtrees, missing/replaced roots, and ineligible STL sizes remain incomplete, and malformed checkpoints error rather than restarting from a misleading empty state. Non-model files excluded intentionally do not denote partial STL coverage.

This tests the native service entry with a generated capability, plus the ordinary Electron IPC route's refusal, not the renderer/Electron process restarting or native Windows. It checks metadata and observes zero payload opens/reads in the scope of the fixture scanner. Real Windows reparse handling, live racing writes, revalidation against an atomic source snapshot, actual hardware, and process-crash recovery of a real install remain unverified. Directory stamps are not source-byte verification. File ordering, path and directory-count bounds are test controls, not release guarantees. The original implementation reread and rewrote the whole bounded JSON receipt for each page and all visible rows returned, which drove about 327 MiB peak process RSS in the first cloud run. Do not enable this route by default; a production design needs a bounded persistent index, bounded page delivery and native qualification.

## Incremental receipt follow-up

A content-addressed compressed row segment stores newly discovered records per advance. A short atomic manifest advances the cursor and commits those segments; the previous manifest remains authoritative through writer interruption. Unreferenced segment files are ignored (fixture teardown removes them). The test clears its decoded cache after each killed writer and reopens the committed segments, verifying their digests. Normal warm advances cache immutable decoded pages and still return the cumulative row array; that array and the cache remain costs to replace before real use. This fixture-only implementation does not prove full-process Windows restart, tamper tolerance when serving a warm cache, or power-loss behavior.

Same generated 27,000-file fixture and benchmark instrumentation, single runs, excludes fixture creation: full JSON 2,261 ms / 327.8 MiB peak / 6,390,339 receipt bytes; incremental 1,426 ms / 135.7 MiB / 2,223,063 bytes (includes compressed segments, manifest and any retained orphans). Both found 25,650 unique paths and read no STL payloads. Time and peak RSS vary by cloud run. The writer died before manifest commit at 10,189 and 18,215 rows and the old committed snapshots were preserved.

## Proposed real-path diff, not enabled

1. In the main process only, add a versioned scan-mode setting, migrated and defaulted to `legacy`. Leave the existing `mountSourceFolders` call and its 10,000-row safety cap unchanged pending separately authorized native qualification. Do not reuse the synthetic capability, fixture checkpoint, or its cache for personal files.
2. After a future approval, issue an explicit resumable grant bound to the existing picker-selected canonical path, grant UUID, volume/directory identity, scan generation and approved mode. Add distinct bounded `advance` and `readPage` IPC operations with the same top-frame sender check. Revalidate grant ID, root, reparse/path boundaries and revocation on every operation; checkpoint under that profile, never in the library. Revocation must abort and invalidate the receipt, and a missing/changed root starts a new generation, not a silently resumed one.
3. Retain the legacy limit for the ordinary path; for the new path make 10,000 a visible threshold, not a silent stop. Materialize only a bounded page per call from a durable index; keep disk/entry/depth/time guardrails. At every guardrail, unresolved error, stale generation or interrupted scan show partial, count and reason. Only a finished, stable and revalidated traversal with no skipped or failed work can say Complete. Rehearse kill/resume and each refusal on Windows with generated folders before separately authorizing real activation.

## Generated-only pagination at the scan service

An explicit, in-process fixture capability plus `fixturePagination` exposes a bounded response. Normal mount/IPC still has no fixture capability or page method. In a generated 11,000-file tree, the ordinary scan returned 10,000 and marked the result incomplete; the fixture path returned all 10,450 unique eligible models in pages of at most 500 and marked Complete only at the end. Revocation during a generated checkpoint suppresses completion and rows, including in a fresh service instance using the same revoked capability. This is not proof of interrupting an ongoing filesystem write, migrating real grants, or bounding total working memory: each page presently slices a cumulative list. The earlier interrupted-writer and cold-corrupt-receipt controls still apply. No real-library or Windows activation.

## Isolated IPC composition and scaling

The generated fixture test registers the fixture handlers with a recording
`ipcMain` double and calls them with controlled sender/main-frame descriptors.
The normal app and preload import no fixture module; ordinary folder grants and
the cap remain unchanged. This tests the handler boundary, not native Electron
IPC transport, an installed renderer, or Windows.

Each response has at most 500 rows. Only one delivery can remain outstanding;
the exact one-use acknowledgment is required before more rows or completion.
The tests reject a second pending request, wrong or duplicate acknowledgments,
and a foreign sender. Cancellation after delivery and revocation from inside
the checkpoint callback both invalidate completion. This guards observed handler
state; it does not assert that cancellation interrupts a disk write already in
progress or retracts a page already returned. Partial rows are not a completed
scan.

Root integration measurements, one fresh Linux Node process per run. Scan time
excludes generating fixture entries; peak RSS is the process high-water mark and
includes generation and harness arrays.

| Generated entries | Exact cumulative eligible rows | Acknowledged pages | Largest page | Scan | Peak RSS |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 27,000 | 25,650 | 52 | 500 rows / 124,590 JSON bytes | 1,543 ms | 99 MiB |
| 54,000 | 27,000 | 71 | 384 rows / 95,706 JSON bytes | 2,890 ms | 119.4 MiB |

The wider run is deliberately half non-model entries and below the 32,768-row
fixture safeguard. It increases the traversal, not the eligible count by 2×.
The service still accumulates rows; peak memory is measured, not bounded by a
page-size proof. No real folder was read.

From the repo root:
```sh
node --test --test-name-pattern='isolated IPC delivers' experimental/iron-foundry-studio/package/test_toybox_source_resume.cjs
IFS_TEST_WIDE_INVENTORY=1 node --test --test-name-pattern='isolated IPC delivers' experimental/iron-foundry-studio/package/test_toybox_source_resume.cjs
```
