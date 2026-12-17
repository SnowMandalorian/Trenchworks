# Toybox large-library readiness: scan before import

**Source:** eefbfa9605316b3ad11ecb12f1c62dea5476da2e. **Synthetic Linux and Chromium only.** No Windows, genuine collections, network categorization, or changes to user source files. Blank-box fixtures are intentionally tiny; this tests inventory and on-demand preview control, not high-poly or NTFS performance.

## Evidence

| Lane | Result |
| --- | --- |
| Native source-folder adapter, Node 24.24 | **Pass within stated limits.** 11,004 synthetic entries, including 1,600 non-STL files, a denied subtree, a symlink, an empty STL and a sparse over-limit STL. Two scans returned the same 9,400 metadata rows and reported four skips plus partial coverage. 882/902 ms, respectively; first run sampled process RSS 50.5→81.4 MiB, repeat 82.0→119.5 MiB. P99 event-loop-delay sample 11–13 ms in this workload. Zero STL payload opens, calls, or bytes on inventory. |
| Hard cap and stale access | **Pass as a bounded refusal; a coverage blocker for larger roots.** 12,004 entries, 10,400 otherwise admissible STL rows; returned exactly 10,000 with incomplete status in 781 ms (sampled RSS 119.4→125.6 MiB). Payload opens and reads still zero. One explicit native read returned the intact 684-byte box, and stale revision / removed permission attempts opened no STL afterward. |
| Production renderer, Chromium 143 | **Pass with replayed native metadata and mocked browser bridge.** 9,400 rows, 32 mounted at a time, honest partial-results warning. Two opens measured 528–961 ms; exact query 146–199 ms. No STL bytes read for browsing, paging, searching or opting in. Explicit valid sample: one 684-byte read, nonblank canvas, 385–555 ms. Cold thumbnail hit: 277–300 ms, zero model bytes, honest “source bytes not rechecked” label. A malformed 19-byte STL showed an understandable invalid/truncated error and no preview. JS heap snapshots: 9.9 MiB before open, 28.7–34.1 after open, 66.0–71.6 after subsequent interactions. These are snapshots, not peak RAM, leak assessment, or Windows timings. A real cold hit also pays for metadata revalidation; the mocked bridge excludes that cost. |

The scanner caps each granted root at 10,000 listed models or 100,000 traversed entries. Above that, “no matching models” does not establish absence from the original folder. **Do not run a real broad scan and claim complete coverage** unless independently measured; for a later approved trial use disjoint, named subfolders beneath the caps or implement resumable paging. Do not silently expand grants to fill coverage gaps. Enumeration is not a geometry read, a catalog filename/size hint is not an exact duplicate, and a thumbnail is not a verified prediction.

## Approval card for a future real-library sample

Ask the owner to approve **the exact folder roots, whether any optional thumbnails may be generated, and the maximum sample size** before reading real model bytes. Present this one-page card privately; do not post it with real paths or filenames.

1. **Cover sheet:** local Desktop and locally mirrored collection as separate grant summaries in one Shelf; use aliases (e.g. “Desktop test set,” “Drive mirror test set”). Mark root metadata scan **complete**, **partial**, or **unavailable**. Show listed count, blocked/skipped count, clipping warning, metadata-only read count, elapsed time and memory. Cloud-only placeholders are not real local assets; do not hydrate.
2. **Sample plan:** up to 24 manually approved files, balanced across the two roots where available, covering trench modules, structures/scatter, figures/vehicles, ambiguous names, suspected duplicates and likely oversized pieces. Allow fewer when a source lacks candidates; record that shortfall. Initial sheet contains inventory metadata only. If opted in, one selected row at a time can create a local thumbnail; no bulk reads, source moves, renames, or uploads. Stop on unexpected file reads, partial/unavailable root, denial or major slowdown; explicitly retain omissions.
3. **Review columns:** anonymous sample ID, origin alias, existing label, proposed *use* (straight run, corner, junction, entrance, transition, cover, filler, focal point), type and variants, evidence (name/catalog/geometry/unknown), reviewer truth (correct / correction / unsure), comparable set or duplicate candidate, and footprint / A1 bounds if actually measured. Keep *same set* distinct from *verified mating* and do not infer opening clearance from overall dimensions. A positive match needs actual matching evidence; abstention is an acceptable outcome.
4. **Decision:** show useful suggestions / wrong confident suggestions / abstentions by source and type. “Keep / change taxonomy / don’t expand,” as an explicit review decision; do not extrapolate accuracy to all assets. No auto-categorization or saved category changes when merely approving the sample.

## Reproduce

Run from the source checkout with an ordinary unprivileged Linux account and disposable /tmp space. No external network expected for the fixture or browser; the renderer must already be built.

    node --expose-gc experimental/iron-foundry-studio/package/test_toybox_large_scan.cjs "$PWD" /tmp/toybox-large-scan-evidence
    python experimental/iron-foundry-studio/tests/toybox_large_scan_browser.py --dist experimental/iron-foundry-studio/dist --chromium /path/to/chromium --manifest /tmp/toybox-large-scan-evidence/rows.json

The native script cleans up its generated tree and leaves only a synthetic metadata JSON in the optionally specified evidence folder. Scripts delete no non-fixture data. Actual Windows, full real-library coverage, large/dense thumbnail throughput, Drive placeholders and installer qualification are **Unknown**.
