# Iron Foundry · large binary STL editing candidate

**Base:** `4ad8b981d16f66fa14671e7a2a8ca64cfd6cae3f` (origin/main on 2026-12-13). **Branch:** `eva/iron-foundry-large-stl`. Isolated preview; no production promotion, Windows installation, third-party geometry, service configuration or terrain generation changes.

## Try it in less than a minute

1. In **Iron Foundry**, use **Open Dense STL**, or select one oversized binary STL in **Import meshes**. The model opens separately from the existing workshop. A slider and numeric input position a guide in source coordinates (mm, Z up). Orbit to inspect the cut. The viewport is a deliberately lightweight proxy, never the edit input.
2. For terriv's `supplyCrate1.stl`, select **Plane cut**, **Z**, **18**, **Keep Z ≤ cut**, **Cut & cap**. The operation removes the top, including ten tiny inward shells entirely above the plane. It does not repair, flip, merge or drop anything by size. On success use **Save working STL** and **Save receipt**. Compare with **Show original**. A failed attempt never substitutes a preview; an earlier successful copy, if present, is labeled separately.
3. To crop from the untouched original instead, change **Operation → Crop box**; set **X minimum −186.125**, **Z maximum 18**, leave the other four sides as supplied, and select **Crop & cap**. Cuts and crops always restart from the selected file; save/reopen a copy for another edit. Closing discards unsaved work. **Save original** uses the selected File, not regenerated triangles. Keep it in place and unmodified while open.
4. These are **working copies**, not print-qualified exports. Inspect scale, orientation, shell count, bed placement and supports independently. In particular, the two crate copies retain their original minimum Z ≈ 6.921 mm. They are not automatically grounded. Existing strict/assembly/hybrid/field validators and service budgets were not changed.

## Verified results

Loopback production builds on a managed Linux x86-64 workstation (9 visible CPUs, AMD EPYC 9V74, 9.73 GiB RAM), Chromium 133.0.6943.0 (software WebGL), Node 24.24.0, pnpm 11.25.0, Manifold 3.5.1. **Not Windows, not physical printing.** Same five private originals and same import sequence on both builds: load the shipped workshop, import a regular STL, try the oversized ordinary picker, then open the dense picker. Baseline ordinary importer rejected wall4 at its 250k-facet gate and the larger three at 24 MiB. Baseline dense mode displayed them but had no edit action. The candidate ordinary picker routes those individual sources to the editor. An in-progress automatic import was cancelled and the same file retried; this was not a full second scan.

| Source | Bytes | Facets | Open before → after (s) | Sampled peak before → after (MiB) | Candidate edit |
|---|---:|---:|---:|---:|---|
| CQ steel frame | 9,786,684 | 195,732 | 0.823 → 0.806 | 649.7 → 889.5 | Z ≤ 7.125; 69,264 faces; 0.824 s. X ≥ −65.125 plus same Z: 46,464; 0.884 s. |
| terriv wall4 | 12,571,484 | 251,428 | 0.827 → 0.843 | 623.4 → 657.3 | View only: 6 zero-area facets. |
| terriv corner1 | 50,690,284 | 1,013,804 | 1.814 → 2.443 | 697.3 → 624.1 | View only: 12 zero-area facets. |
| terriv corner4 | 106,397,484 | 2,127,948 | 3.336 → 3.415 | 704.7 → 634.5 | View only: 149 zero-area facets. |
| terriv supply crate | 234,609,284 | 4,692,184 | 5.352 → 5.905 | 654.2 → 1,480.2 | Both full-resolution operations below passed. |

The **4,692,184-facet artist original** (`5c801c417468d32d17808ee6e9af891a2f1db3000c6734f158fa71a71b9ac2bb`) has one main exterior plus ten inward shells. Exact position, oriented edge, single fan, nonzero signed shell volumes and global positive volume checks passed. For the ten inward shells, all 80 vertices had winding one against the other surfaces. Both edits explicitly exclude them. This is a containment witness, not a general proof against self-intersections.

| Edit | Button to result | Save | STL bytes | Facets | Unchanged source records | Final cap faces |
|---|---:|---:|---:|---:|---:|---:|
| Z ≤ 18 | 24.741 s | 0.242 s | 163,811,184 | 3,276,222 | 3,260,700 | 6,190 |
| X ≥ −186.125 and Z ≤ 18 | 23.677 s | 0.239 s | 131,483,184 | 2,629,662 | 2,609,790 | 3,150 X + 5,818 Z |

The first crop pass creates 3,469 X-cap faces; the subsequent Z cut clips that cap. Both downloaded files independently rechecked: one component, no unpaired/overused/reversed edges, zero-area or nonfinite triangles; all original 50-byte facet records strictly within the kept region were unchanged and in order. A separate replay with the loopback launcher reproduced the cut SHA-256. The browser's original-file download after both edits matched the full source checksum. See [machine-readable receipts and hashes](IRON_FOUNDRY_DENSE_RESULTS.json), including per-pass timings.

- Cut SHA-256: `20198432c1e5564f0858999ba1289e3792feb52ed58e47df160c44357fdebc87`
- Crop SHA-256: `437fc8fe245958bbd4173f57d167375d29f699ba62c77c650da6ad06c46b7c7e`
- Main-thread 50 ms heartbeat during crate open/cut/crop: 117/494/473 ticks, largest observed gap 138/90/81 ms. Longest observed open gap on this real set was 331 ms on CQ; not a smooth-frame-rate guarantee. Cancellation during crate topology work exposed no download and retry succeeded. Import and edit failures leave the existing scene/library alone. Truncated and nonfinite files are rejected.
- Times include UI events and output readback/preview, not printer slicing. Open ends when the canvas is visible, not GPU completion. Peak is a 50 ms sample of the sum of Chromium process RSS across each case, including startup state after the ordinary fixture, screenshots and downloads (shared pages can be counted twice, short peaks missed). Candidate includes edits where possible; baseline is read-only. Timings are single observations, not promises of speed-up. Controls are from [terriv](https://terriv.itch.io/tabletopstuff) and [medicationforall/cqindustry](https://github.com/medicationforall/cqindustry/blob/c5830783dc7c8743d9d787698dc1a5bb0c7a79bc/stl/power_steel_frame.stl).

**Larger synthetic control, not another artist original:** 30 translated disjoint repetitions of the CQ steel frame; 5,871,960 triangles, 293,598,084 bytes. Chromium opened in 7.871 s; Z ≤ 39.125 cut + recheck in 46.068 s; download in 0.356 s. 5,883,480 output triangles, 294,174,084 bytes, 450 closed shells, 90 loops, 5,940 cap triangles and 5,865,660 byte-identical interior records. 1,276.9 MiB sampled peak tree RSS, largest 50 ms heartbeat gap 165 ms during edit. The shallow cut deliberately retains almost the entire source to stress serialized output as well as intake. Other jobs were running; do not interpret the lower sampled peak as a trend. This does not establish a universal limit.

## Why this path

- The existing browser/Colossus experiments showed that modifying a full source via the solid kernel could change the original facet count, and [Phase II](IRON_COLOSSUS_PHASE_II.md) established a separate 60 MiB native service gate and a 2 GiB worker budget. An earlier crate **intake** was not an edit. Here the browser finishes the requested operations without raising those budgets or introducing a local service. No Blender or native fallback.
- Dense **inspection** in Iron Foundry can stream an exact-length binary table beyond the old 256 MiB/5M viewer ceiling. Each of two passes reads up to 16,384 facets (819,200 B) per block; a bounded grid/reservoir produces at most 100,000 preview triangles. A rendered approximation may lose detail, including showing shading ridges on a mathematically flat cap. Never measure it as the output. The original File, source hash and bounds are separate. The 5M/256 MiB Field links, multi-file library, existing ASCII/GLB handling and ordinary solid worker remain independent.
- Dense **editing** has an explicit work-array budget. Seven typed arrays need about 63 bytes per input face (exact-float coordinates and index, corner IDs, directed edge table, vertex links, shell union and volume). Each table set is limited to 512 MiB; approximately 8.52M facets including output, a resource bound **not** a verified operating ceiling. Normal jobs reuse one set. A growing result beyond the reservation can temporarily need a second set; neither this nor Blob storage, WebGL, projected loops and browser overhead are an RSS guarantee. Up to 131,072 distinct rim points per plane, a bounded cavity sweep and hash probe guards provide further failure exits.
- A fresh dedicated worker re-reads the original, checks the digest, exact oriented edge pairing, connected vertex fans, signed shell volumes and containment of inward shells. It clips axis-aligned halfspaces in source coordinates, copies intact faces, and computes canonical shared intersections at binary STL Float32 precision. Only complete 2-D loops enter Manifold WASM triangulation. It checks orientation and cap area, then audits the **serialized** Blob again, compares SHA-256 over untouched 50-byte records in order, checks all bounds and volume, and hashes the edited preview source again. A rejected operation never enables a new download. Cancellation terminates even a synchronous kernel call.
- Not a general self-intersection, arbitrary plane, freeform Boolean, material, minimum-wall, support or printability proof. Separate outward shells can overlap; an entirely coplanar facet, ambiguous precision or an untriangulable contour can block a cut. Shift the cut and retry; no hidden mesh repair. The inspected real trench assets need explicit offline diagnosis before any repair. A sensible next change, if authorized, is a separate opt-in repair preview with reported deltas, **not** a larger byte gate.

## Isolated Windows handoff

Use a new folder under `A:\Projects\`, never the installed checkout or its updater. If using the supplied offline source, extract to that new folder instead of cloning. With Node 24 and pnpm available, from PowerShell:

```powershell
Set-Location A:\Projects
git clone --single-branch --branch eva/iron-foundry-large-stl https://github.com/SnowMandalorian/Trenchworks.git Trenchworks-IronDense-Preview
Set-Location .\Trenchworks-IronDense-Preview
pnpm install --frozen-lockfile
pnpm test
pnpm build
pnpm preview --port 4283 --strictPort
```

Open `http://127.0.0.1:4283/src/foundry/index.html` in desktop Chrome or Edge, preferably a separate profile. Use the numbered steps above. Compare `Get-FileHash -Algorithm SHA256 -LiteralPath <file>` against the receipt. If the remote branch was not published, use the source archive or apply the supplied patch to the pinned baseline in a new branch. Stop the temporary server with Ctrl+C.

For automated replay use Python 3.10+ with Playwright, Chromium and psutil (NumPy only for the synthetic case). Provide the private files named in the JSON to a directory **outside** this checkout. Keep evidence directories separate for baseline and candidate. No originals or generated STL files are tracked. The script starts its own ephemeral loopback server from a production build.

```powershell
$assets = 'A:\Projects\IronDense-Fixtures'
$evidence = 'A:\Projects\IronDense-Results'
python tests/dense_edit_browser.py --serve dist --assets $assets --evidence $evidence
python tests/dense_edit_browser.py --serve dist --assets $assets --evidence $evidence --synthetic
# Optional: add --case crate --keep-stl to the first command for private STL verification.
# For the original build: use this same script with --serve <baseline-dist> --baseline.
```

Cloud checks: `pnpm install --frozen-lockfile`, `pnpm build`, TypeScript check, regular and dense browser smoke tests, five-real-source before/after matrix and the repeated-frame stress case passed. `pnpm test` could not create the tsx CLI IPC socket in this environment (EPERM); running the same tests directly with `node --import tsx --test tests/*.test.ts` gave 72 passes, 0 failures and 2 optional original Siege Lines fixture skips. Includes six new deterministic dense-edit tests, rotated Corner mating and seed 55 full-wear fused/split regressions. Physical fit, slicing, other devices and Windows performance remain unverified.
