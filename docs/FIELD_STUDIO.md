# Field studio

> Historical handoff. For the installed Windows release, current limits and workflow, see [Production](PRODUCTION.md).

Field studio assembles existing STL and embedded GLB files. It starts with an empty board. The normal workshop remains available for extraction, cropping, arbitrary transforms, Boolean operations and qualified part exports.

## Run

Use Node 22.12+ and the pinned lockfile. Run `pnpm install --frozen-lockfile`, `pnpm build` and `pnpm preview --port 4298 --strictPort`. Visit [Field studio](http://127.0.0.1:4298/src/field/index.html) and keep the same browser profile, host and port for local saves. The private collection is an optional local mount. The repository build works without it.

## Assemble existing pieces

1. Drop ordinary mesh files on the board. A batch is spaced out from the drop point. Existing IDs are reused. The **Open** control also accepts v1 `.iron` libraries, adding their parts while leaving the board layout alone. Use **My parts** to place more instances.
2. Click to place at the origin, or drag from the library. Drag a placed piece to move it. Shift-click to add or remove selection. Alt-drag a selected object for an unsnapped move. Drag blank space to orbit. Right-drag pans. **Top**, **Fit field** and **Frame selection** reframe.
3. **Draw a run** takes the selected mesh and repeats it between the two centres you drag across. The original remains. Set pitch from the kit's actual spacing and adjust yaw offset for the native run axis. For example, a Y-oriented 70 mm section takes pitch 70 and offset −90°. **Build array** counts the selected group as the first cell. Negative pitches reverse the direction. Positions and overlaps are intentional user choices. There is no connector solver, automatic collision correction or board-edge clipping.
4. Use R for a quarter-turn about the group's mean XY, Ctrl+D to duplicate, Delete to remove, arrows to move, Shift+arrows for 1 mm, Ctrl+Z/Y to undo/redo. Numeric transforms use the first selected item as a reference. A scale change scales the pieces around their own pivots. Select every occurrence from **Parts list** or use **Swap part** on a subset. A replacement keeps each placement's centre, yaw, scale and bed height.
5. **Cut or extract part** opens the original in the workshop. Select a shell or plane and save a working copy. Return via **Field studio**, select a board placement and swap in the copy from **My parts**. **Open selection in workshop** instead transfers a freeform snapshot of a section in world coordinates. A snapshot is independent of the board. Existing limits of 128 instances and 450,000 original faces still apply there. Use the workshop for qualified exports, in printable sections. No automatic cutting at bed boundaries is performed.
6. **Save** and **Reopen** use the typed name in this browser. Autosave restores the last board. **Save .field** embeds every used working mesh once. Keep portable backups. Clearing site data can remove browser saves and unbacked originals.

## Data and bounds

- Model coordinates are Z-up in mm. The field anchors a mesh at its native XY bounding centre and minimum Z. The workshop bridge uses the original pivot and compensating translation. Camera transforms never enter an exported mesh.
- Board limits are 20 m on either axis, 2,048 placements and eight million displayed triangles. A worker makes disposable viewport meshes with meshoptimizer. A geometry buffer and instanced draw are shared by all placements of one ID. The session budget is 96 MiB for cached preview arrays. Reloading clears unused previews. Editing and scene transfer use the actual library mesh.
- `.field` begins with a little-endian uint32 JSON length, up to 2 MiB of UTF-8 `iron-field/1` JSON and one ordinary `iron-foundry/1` library. The header holds width, height, grid and unique IDs with asset, XYZ, angle and scale. The loader validates the layout, checks every required ID and reuses the v1 importer and checksums. A field is a portable layout, without a print certificate.
- Optional private host endpoints are same-origin GET `/field-shelf.json` (array of `Card` in `src/field/model.ts`), `/field-thumb/<sha256>.png`, `/field-source/<sha256>.stl` and `/field-example.field`. Serve only trusted local catalogs, restrict to loopback and validate the requested hash against an allowlist. Imported bytes are rehashed. `?example` loads a mounted example only when there is no autosaved board. No asset, catalog or local path belongs in version control.

## Dense reference gate

**Open dense STL** requires binary STL, at most 256 MiB and 5,000,000 facets. The largest valid binary with that count is 250,000,084 bytes. Ordinary imports remain limited to 24 MiB and 250,000 faces. Use ordinary intake for ASCII STL and compatible GLB.

The dedicated worker reads 16,384 facets per slice. The first pass validates length and every coordinate, hashes original bytes incrementally, counts exact zero-area facets and measures bounds. The second pass uses an 88³ grid, recent repeated-face suppression and a deterministic reservoir capped at 100,000 faces. The representative surface can omit entire components, merge fine features and change topology. It is a visual guide. Only the explicit **Save reduced working copy** action ingests it as an unqualified, independently hashed child with lineage. The dense source never enters the part library, CSG or print pipeline.

Originals are keyed by SHA-256 in the separate `IronFoundry-references-1` database. Metadata and bytes commit in a single transaction, with a key recheck under the write lock. Cancellation terminates the worker, ignores stale progress and can abort a pending write. Completed imports remain available. Use **Dense → Download original** for backup. Reference originals are excluded from both archive formats.

## Verification on Windows

Run `pnpm test`, `pnpm build` and `node --import tsx scripts/iron-hashes.mts` with full history. For a production browser pass, run the server above. With Playwright Chromium installed, use these PowerShell commands. Set `PLAYWRIGHT_MODULE` to the module's file URL if installed in a separate QA directory.

```powershell
$env:TRENCHWORKS_URL = 'http://127.0.0.1:4298/'
$env:FIELD_LIMIT_TEST = '1'
node --import tsx tests/field.browser.mjs
node --import tsx tests/iron-foundry.browser.mjs
```

On the test host, all 63 tests passed with the optional original and corrected Siege Lines fixtures available locally. Those two tests skip without their inputs. The four guided baseline hashes matched fa7c80f. Both production browser checks passed, including v1 recovery, strict exports, drag/drop, a drawn run, extraction and swap, portable restore, injected quota refusal and transaction abort, mid-read cancellation and a 5,000,000-facet synthetic input. Quota failures were simulated in an isolated browser context. No disk was filled.

Private acceptance used x64 Windows Chromium 160.0.8195.19 with software WebGL. From a fresh browser context, open each binary in the dense picker, compare byte count, dimensions, bounds, facet count and SHA-256 with the acquisition receipt, then download and hash the original. Repeat the largest file twice more. Reload, open each stored reference and compare downloaded bytes again. All four original hashes matched before and after reopen. The 48-item starter restored. The 85-placement field reopened using eight distinct imported assets.

| Original facets | Original bytes | Open through preview, seconds |
|---:|---:|---:|
| 251,428 | 12,571,484 | 0.94 |
| 2,127,948 | 106,397,484 | 3.20 |
| 2,651,198 | 132,559,984 | 3.77 |
| 4,692,184 | 234,609,284 | 5.96 / 5.89 / 5.99 |

For the three largest-file runs, sampled worker V8 heap plus backing storage peaked at 59 / 58 / 60 MiB. Renderer working sets reached 258 / 252 / 270 MiB. Sums across this browser's processes reached 844 / 867 / 946 MiB. Worker samples used Runtime.getHeapUsage about every 120 ms. Windows working sets sampled about every 850 ms can double-count shared pages and miss brief spikes. The first run installed a new source and subsequent runs reused its hash. These measurements cover browser intake and initial preview, excluding download. They establish no hardware, print, clearance or physical-fit qualification.
