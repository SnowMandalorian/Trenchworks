# Iron Colossus Phase I | Windows integration preview

> Historical handoff. For the installed Windows release, current limits and workflow, see [Production](PRODUCTION.md).

This branch starts at b29086c (#57), one commit above c261584 (#56), on de06de5 (Iron Unity #47). Both fetched PR heads matched the Eva branches. The two handoff commits changed only experiments/iron-colossus. Review production changes with "git diff b29086c..HEAD". This preview uses an isolated checkout and browser origin. The stable launcher, storage, modular editor, 120 mm profile and existing project schemas remain unchanged.

## Start and use

Double-click Start-Colossus.cmd on Windows x64. First setup needs uv, Node 22 and pnpm on PATH and network access to install dependencies. The launcher creates .iron with Python 3.12, pinned binary wheels and the frozen JS lock, builds the app, then opens http://127.0.0.1:4879/src/field/linked/index.html. Later launches reuse that build offline. Run Start-Colossus.cmd setup after checkout updates. Keep the server window open. The browser alone supports pose baking, but native editing requires this local server.

The optional approved shelf uses TRENCHWORKS_SHELF, a single directory path in .iron/shelf.txt, or the sibling Iron Foundry Library/Eva. The preview reads its catalog, thumbnails, example and allowlisted STL names. A new browser origin has its own retained originals. Existing archives can still be opened in their original workspaces. Never copy browser storage databases between profiles.

1. Choose Linked originals from Field Studio or Iron Foundry. Both dense inspectors can open their original directly in a new linked tab. To extend an existing layout use the linked tab's picker, drop a binary STL, choose a retained original, or search Local shelf.
2. Drag on the plane or enter XYZ, yaw and uniform scale, then Apply. Position is measured at the center of the XY bounds and minimum Z. Grid 0 gives free movement. Board size is a visual aid. Shift-select to group, move or turn about the mean XY. Mirror and scale act locally. Duplicate offsets by 35 mm. Ungroup to export a member.
3. Save layout writes colossus-layout/1 with file names, SHA-256 links and up to 50 undo snapshots, trimmed for a bounded header. It contains no geometry or paths. Reopen the layout, then choose the missing STLs together or individually. A wrong hash blocks recovery. Undo history requiring removed sources is skipped. Save source files and separate edit receipts alongside the layout.
4. Bake one STL performs a full-count transform from the original. Iron Foundry applies a native solid operation to one part. Component 0 is largest by source volume. Cuts retain the positive half-space. Crop bounds and separately selected Boolean operands are in world millimeters. Use the download as the next source via Place edited copy, then position it. The copy starts centered and grounded. Preserve the downloaded bytes for reopening. Save last bake receipt before editing again.
5. Strict support-free only blocks rejected or over-budget downloads. Review, conventional supports and assembly can export unqualified files. Intent never overrides the strict result. A supported part needs separate slicing. Assembly exports are individual world-coordinate components. Check grounding, bed placement and fit individually. A strict pass is a digital geometry screen only.

## Implementation and limits

- Production Field Studio reuses its Stage, instancing, field model and dense scan worker. The #51 proxy model and bake worker now live under src/field/linked. The lab re-exports the same model and bake implementation. The renderer alone converts Z-up to Y-up. Jobs use v1, millimeters, SHA-256, row-major matrices on column vectors with translation at 3/7/11. Reflections reverse winding once. Browser baking refuses collapsed triangles and checks the original digest, pivot and count.
- 5,000,000 facets and 256 MiB per binary input, 96 MiB combined preview arrays, 8 million displayed faces and 2,048 placements. Serialized gate worker rehashes output, calls unchanged verifyStl up to 600,000 faces, and requires positive signed volume, bed triangle, zero minimum Z and 245 mm envelope. This gate does not check all self-intersections, wall thickness, adhesion, orientations for supports or collisions.
- The loopback Python server serves dist and enforces Host, same-origin browser requests and a custom job header. No arbitrary path or command parameters. Use on a trusted single-user machine. Loopback checks do not isolate hostile processes already running locally. The optional shelf mirrors scripts/localShelf.ts using Sec-Fetch-Site and the catalog allowlist.
- A single active job accepts 60 MiB combined and up to four operations. Minimum available resources are 2.5 GiB RAM and 4 GiB temporary disk. Native execution has 90 seconds, upload 30 seconds with 15-second socket timeout. The Python interpreter joins a 2 GiB Windows Job Object before importing the native module. The venv redirector alone gave misleadingly small RSS readings. Job commit and sampled tree RSS are different measurements. Closing the job kills the worker. Requests can cancel by ID. Progress includes scan and bake percentages, native elapsed time and readback stage.
- The wrapper calls #48 native work through its existing private worker entry point. Input and operand hashes, topology and serialized STL are checked before a same-directory rename in private staging. The browser verifies downloaded bytes again before offering a file. Explicit cancellation, timeout, worker failure or bad readback yields no published candidate. Normal completion removes staging. Forced termination of the entire host can leave OS temp files. No repair or preview fallback. Bounded browser WASM remains in the existing workspaces. Blender stays optional for authoring and diagnosis.

## Windows evidence | 12 December 2026

Windows 11 Pro, i7-8700, 31.9 GiB visible, about 8.8 GiB free initially. Node 22.24.0, pnpm 12.29.0, Python 3.12.9, manifold3d 4.0.0, NumPy 2.5.5, psutil 7.2.2, pywin32 312, Chrome 159.0.8154.58, WASM 3.5.1, Blender 5.3.1. Single observed runs under desktop load. Timing scopes differ. No general throughput guarantee.

| Test | Measured outcome |
| --- | --- |
| Iron Unity dense inspector | 251,428 wall in 0.89 s, 2,127,948 corner in 2.91 s, 2,651,198 sandbags in 3.42 s, 4,692,184 crate in 5.50 s. Exact downloads and hashes matched. |
| Shelf to linked view | Crate in 5.94 s, 27,290 display faces, 32 placements turned together. Inspection and composition only. |
| WarLayer corner | 2,989,170 original faces to 51,900 display faces in 3.38 s. Native streamed reference pose 4.37 s. The mirrored browser bake retained all faces. Independent ordered comparison found max axis error 0.00000763 mm. |
| WarLayer barrels | 592,252 faces. Native harness extraction 2.82 s, midpoint cut 1.98 s. Half-box crop refused invalid edges. One rotated cut also failed serialized topology. A separately chosen 0.5 scale, zero yaw, Z ≥ 16.604 cut passed in-app in 2.42 s at 270 MiB peak job commit, 150,712 output facets. |
| OpenForge circle | Section harness 6.37 s, 474 MiB process high-water, two strict parts, zero serialized gap, 383.400 mm² per seam face. All 211,630 eligible raw triangles matched before serialization. |
| Exact Smithsonian BA-272 | 150,000 original faces. Native 1.5 mm hem cut 145,546 faces and 3,662.799696 mm³. This test cut is separate from the seated uncut memorial. |

Matched CQIndustry frame from the handoff, 195,732 facets. For the Z ≥ 8.125 cut the independent source integral predicted 12,585.589859 mm³. Native process tree took 1.149 s at 132 MiB sampled peak, 123,158 facets and 12,585.589860 mm³. WASM took 0.991 s from click to ready, 128,892 facets and 12,585.589858 mm³. Blender startup and job took 6.245 s at 542.3 MiB sampled tree peak, 129,252 facets and 12,585.589147 mm³. All paired edges passed readback. All fail strict support-free printing. Native leads for this operation because it is controllable and reproducible on Windows. These measurements do not establish that it is universally faster.

| Integrated Foundry job on frame | Worker and readback seconds | Peak job commit MiB | Output facets |
| --- | ---: | ---: | ---: |
| Solid pose | 1.172 | 121 | 195,732 |
| Largest component | 0.891 | 112 | 21,724 |
| Plane | 1.094 | 131 | 123,158 |
| Crop to lower X half | 1.032 | 124 | 93,574 |
| Union | 1.031 | 116 | 66,348 |
| Intersection | 1.094 | 131 | 123,162 |
| Subtraction | 0.953 | 116 | 66,632 |

All three browser-triggered Boolean downloads matched the native CLI SHA-256 results. Independent serialized volumes were 798,342.255953, 12,585.589860 and 8,592.255953 mm³ respectively, within 0.0001 mm³ of expectations. Subtraction has six shells and fails the single-solid gate. No frame result in this table passed strict printing.

## Cathedral of Ash | private acceptance package

The nine-placement scene uses eight exact source links. The #57 section adapter built two 180 × 240 mm halves and measured the actual BA-272 foot. Only that socket was built. World XY is translated by (-180,-120) from Eva's plan, with the same Z 40 bearing plane. The adapter is still a developer harness. The app placed, saved, reopened and exported the actual sections. Independent seam areas were 943.620 mm² each with effectively zero gap. The coupon has 0.20 mm nominal clearance per side. Real fit is unknown.

The WarLayer damaged ruin substitutes for BA-001. Two OpenForge colonnades reprise the BA-268 substitute and the CQ frame reprises the BA-147 substitute. Damaged barrels and the placed cut illustrate scatter instead of BA-245 rubble and the BA-274 boulder. BA-101 is absent. No fit claim for substitute architecture. Blender reused the art-fit material and light setup for visual renders and reported three duplicate triangles removed during import. The saved print candidates came from the app.

After relinking all eight sources in a fresh tab, the cut and both strict foundation exports reproduced byte-for-byte. Bambu Studio sliced the actual two STL exports separately with A1 0.4 mm, 0.20 mm Standard, PLA Basic and supports off, 20 and 208 layers without warnings. The eastern half also loaded and sliced in the desktop GUI at its existing 0.28 mm Extra Draft profile. The coupon sliced at 0.2 mm nozzle and 0.10 mm layers. Memorial fails strict overhang. Tree supports left one unsupported region. Conventional automatic supports at 45°, 0.18 mm XY clearance and 5 mm outer brim on 0.2 mm A1 Standard returned no warning. Review support contact before printing. No printer command, physical fit, magnet or adhesion test.

## Regression and next review

Frozen install, pnpm test (66 passing, two optional Siege Lines fixture skips), pnpm build and node --import tsx scripts/iron-hashes.mts (four guided hashes match post-bevel controls). The proxy and section tests passed 14 checks. The native CLI suite passed 10. Existing iron-foundry, field, dense and unity browser tests passed in Chrome, including the 4,831-row shelf and exact retained originals. Dense dialog assertions now enumerate the three allowed controls including handoff. Study files, local paths and artist geometry stay outside Git.

Run these additional checks from the repo root after setup. Install the browser-only dependency in a separate test environment if desired.

    .iron\Scripts\python -B scripts\test_colossus.py -v
    uv pip install --python .iron\Scripts\python.exe playwright==1.66.0
    .iron\Scripts\python -B scripts\colossus_browser.py
    node --import tsx --test experiments/iron-colossus/proxy/proxy.test.ts experiments/iron-colossus/section/section.test.mts experiments/iron-colossus/section/adapter.test.mts

The Windows suite exercises hard limit, timeout, cancellation, recovery, digest mismatch, exclusive port and cross-origin refusal. The browser smoke covers both inspector transfers, group edits, relink, undo, strict refusal, cancel/retry, extraction and placing a derived part.

Next milestones are physical seat and seam coupons, interactive cut and section previews, durable multi-step provenance across derived files, measured self-intersection and thickness checks, and a larger native solid budget only after additional benchmarks. Keep this draft separate from stable until review.
