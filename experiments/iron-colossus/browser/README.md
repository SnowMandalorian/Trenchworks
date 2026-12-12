# Iron Colossus • full-resolution browser bench

Isolated experiment on Iron Unity `de06de5bb9c47f42b84867224ea0cf5577eb20d9`. No changes to production intake, the normal workers, Field Studio, storage, the build's entries or the print gates. This bench **does not produce print approvals**. It works directly from a selected binary STL, not a viewport decimation, and never writes to the source.

## Run and reproduce (PowerShell, from repo root)

Use an isolated checkout under the owner's Windows project workspace. Use the project's Node and pnpm versions. Run from the repository root, not the experiment folder.

```powershell
pnpm install --frozen-lockfile
$b = "experiments/iron-colossus/browser"
pnpm exec vite build --config "$b/vite.config.mjs"
pnpm exec vite preview --config "$b/vite.config.mjs" --host 127.0.0.1 --port 4441 --strictPort
```

Open http://127.0.0.1:4441/. Try **Original** → `examples/iron-foundry/ruin-and-pier.stl` → **Measure and index only** → **Run recipe**. Expect 1,112 facets and 560 distinct points. Choose the largest component, then optionally append the cut operation below. Save the receipt and working STL separately. For CSG, index the tool first and enter its digest in the Boolean preset. Do not use assets without applicable processing rights.

```json
{"version":1,"sourceSha256":"59578538bebd0b0b33e1f28708a0359df8ac725bf8a1370c2d68495ae242b449",
 "operations":[{"op":"component","index":0},{"op":"cut","normal":[0,0,1],"point":[0,0,3.25]}]}
```

In a second shell, with Playwright and a Chromium runtime already provisioned:

```powershell
$b = "experiments/iron-colossus/browser"
# Optional: $env:PLAYWRIGHT_MODULE = "file:///C:/.../playwright/index.mjs"
# Optional: $env:CHROMIUM_BIN = "C:\...\chrome.exe"
node "$b/bench.mjs"
# Private test inputs: set $source and $floor to chosen authorized binary STLs.
# Use PowerShell 7 (UTF-8) when redirecting JSON:
node "$b/cases.mjs" index $source > "$env:TEMP/index-jobs.json"
node "$b/bench.mjs" "$env:TEMP/index-jobs.json"
node "$b/cases.mjs" edit $floor > "$env:TEMP/edits.json"
node "$b/bench.mjs" "$env:TEMP/edits.json"
node "$b/cases.mjs" floor $floor > "$env:TEMP/csg.json"
node "$b/bench.mjs" "$env:TEMP/csg.json"
node "$b/stress.mjs" $floor > "$env:TEMP/instances.json"
node "$b/bench.mjs" "$env:TEMP/instances.json"
node "$b/stress.mjs" > "$env:TEMP/throughput.json"
node "$b/bench.mjs" "$env:TEMP/throughput.json"
```

`$floor` is Devon Jones' [OpenForge circle_floor_1.stl](https://github.com/devonjones/OpenForge/blob/5156fc7403e630505c27dbd59115b0f11628115e/modules/rise_of_the_runelords/skull_crossing/magic_circle/circle_floor_1.stl); its exact hash is enforced for the box and repeated-scene harnesses. The optional test manifests contain local paths; keep them private. The harness creates temporary fixtures (allow at least 1 GiB for the large throughput run). Only run your own trusted manifests. The entry loads files locally; the CLI generators, unlike the browser engine, may read an input into memory all at once. The default smoke suite uses only repository fixtures. The harness checks downloaded hashes and sizes. For kernel output it also reads the actual STL back independently in Node, requiring finite, nondegenerate triangles, oppositely paired edges and positive signed volume consistent with the kernel. This check is not a substitute for production topology, clearance, support, slicer or physical checks.

## Protocol and safety

- `run({source,recipe,tool?,indexBudget?}, signal, onProgress)` in client.mjs starts a disposable module worker. Inputs are File/Blob references. Index inspection returns a receipt only. Successful edit jobs return `{receipt, blob}`. Abort terminates synchronous WASM too. A 120 s watchdog is a bench safeguard, not a measured SLA. An error discards the unpublished output. Recipe v1 uses sourceSha256 (lowercase hex; optional on discovery, always captured in completed receipts), Z-up mm, row-major affine with translation at 3/7/11 and column vectors. STL is unitless; the owner must confirm scale.
- `index` alone: measure unmodified Float32 coordinates and incremental SHA-256 in 16,384-facet slices (819,200 bytes), build an exact typed-array open addressing index, no export. Signed zeros share a key. Canonical indexing does not establish closure. `transform` alone: stream with the same slice size, flip winding for a negative determinant, recalculate normals from rounded output, discard STL attributes, fail on invalid or zero-area output. This path never assumes or certifies topology. Only one transferred block is in flight; staged browser Blobs still consume output-sized storage.
- Other recipes load indexed geometry through Manifold 3.5.1 WASM. The browser rejects a kernel intake that changes facet count, empty results and nonpositive volume. Unchanged count does **not** prove geometric equivalence. `component` is zero-based descending signed volume then min/max bounds (check ties when comparing kernels); `cut` keeps the positive half-space through `point`; `crop` intersects a `min,max` box. `union` and `subtract` use one selected `toolSha256` across the recipe. Each `transform` in a multi-op recipe uses the kernel. No automatic fallback, seam repair, decimation, proxy substitution, catalog access or chassis conversion.
- A 512 MiB default index-array budget covers the 343 MiB exact worst-case reservation for the largest acquired source (not all worker allocations). The observed five-copy cut sampled 589 worker bytes per input face. The bench screens **solid** jobs at 800 bytes/face against a 1 GiB planning budget, including tool counts; this is a provisional safety margin, **not** a hard process limit or a guarantee that Booleans fit. Index-only and streamed transforms do not share that CSG screen. A production design needs browser/device-specific admission, cancellable job isolation, native fallback, storage quota handling and full serialized revalidation. Do not treat a same-count result or a bare STL as an archival indexed master.

## Measured on Linux cloud, not a Windows projection

Chromium 143.0.7499.0 (headless), Node 24, production Vite bundle. [Raw receipts and failures](measurements.jsonl) record 28 distinct jobs, 18 completed and 10 refused. The 14 additional rows marked `recheck` repeat five index inspections and nine edits; all nine repeated output hashes matched. The smoke suite separately passed index, translation, mirror, component + cut, crop, union, subtraction, seven invalid cases and Escape followed by a new job. No intentional timeout test. Clock = Playwright click to ready, excluding file selection, download and independent checks; pairs are first / repeat, not confidence intervals. Memory = highest observed worker V8 heap + backing store sample at nominal 50 ms, **not** process RSS; misses transient peaks and staged Blob storage. Other workloads shared the machine.

| Source and operation | Input faces | Wall ms | Worker MiB (first) |
|---|---:|---:|---:|
| St Hugh, index | 102,272 | 177 / 251 | 12.7 |
| Trench wall 4, index | 251,428 | 279 / 353 | 26.1 |
| Trench corner 1, index | 1,013,804 | 1,113 / 1,659 | 108.9 |
| Trench corner 4, index | 2,127,948 | 2,005 / 5,238 | 224.3 |
| Supply crate 1, index | 4,692,184 | 4,075 / 7,953 | 407.3 |
| CQ steel frame, mirror | 195,732 | 328 | 9.1 |
| CQ steel frame, cut Z ≥ 8.125 | 195,732 | 1,278 | 99.5 |
| OpenForge circle floor, cut | 211,640 | 3,190 / 1,312 | 108.8 |
| Two separate floors, cut | 423,280 | 2,786 / 3,178 | 233.5 |
| Five separate floors, cut | 1,058,200 | 6,459 / 6,851 | 594.4 |
| Repeated triangle, affine throughput only | 5,500,000 | 6,957 / 7,077 | 65.6 |

The floor mirror kept all 211,640 faces. The half-width crop returned 105,718. Extracting component 0 gave 91,875.295 mm³. Union and subtraction with the common 8 × 9 × 5 box at (46,45,−3) returned 92,091.295 and 91,731.295 mm³, respectively; the difference matches the 360 mm³ tool. The steel frame cut returned 128,892 faces and 12,585.590 mm³. Each of the eight distinct successful kernel outputs passed serialized edge and signed volume checks. The five-floor case repeats one real design, and the 5.5M case is a **non-solid** streaming stress control. Neither proves a 5M Boolean or a print-ready part. The larger acquired files were only indexed.

**Important rejection pattern:** St Hugh and CQ control platform alt transformed intact by face count, but Manifold intake changed 102,272 → 102,256 and 329,036 → 329,032 faces respectively. Gothic corner 1 top also changed 824,748 → 824,354 and the streamed mirror hit an invalid or collapsed output triangle. The strict gate rejected cut, crop and component for all three before editing. These are not nine independent kernel bugs. The bench cannot determine whether intake normalization preserved every sculptural feature. Keep the originals and route these to explicit, measured repair review rather than relaxing production checks.

Artist inputs are excluded. Besides OpenForge above: [Lincoln 3D Scans, St Hugh](https://threedscans.com/lincoln/saint-hughs/), [terriv, tabletop terrain](https://terriv.itch.io/tabletopstuff) (inspection only), [medicationforall, CQIndustry](https://github.com/medicationforall/cqindustry/tree/c5830783dc7c8743d9d787698dc1a5bb0c7a79bc/stl) and Terrain4Print's Gothic_scifi_ruin_4907352.zip. The CQ steel cut uses the shared recipe at Z = 8.125, not the automatic midpoint in `cases.mjs`; reproduce by replacing the generated cut's point with [0,0,8.125]. Repeated-scene inputs use the source's unscaled numeric coordinates; all comparisons assume Z-up mm, not verified real-world scale.

## Supplement: common v1 Booleans and a grounded scan

The bench now accepts `{"op":"intersect","toolSha256":"…"}` under the same rules as union/subtract. It also checks the transferred buffer is detached. The shared recipe uses **row-major**, not the column-major layout in the earlier design proposal. The unchanged tool is already in source coordinates.

```powershell
# Same build and second terminal as above. Uses your own authorized files.
node "$b/cases.mjs" intersection $floor > "$env:TEMP/intersection-jobs.json"
node "$b/bench.mjs" "$env:TEMP/intersection-jobs.json"
node "$b/cases.mjs" replay $steelFrame $intersectionJson $capBox > "$env:TEMP/cap.json"
node "$b/bench.mjs" "$env:TEMP/cap.json"
node "$b/cases.mjs" replay $scan $shrineTransformJson > "$env:TEMP/shrine.json"
node "$b/bench.mjs" "$env:TEMP/shrine.json"
```

`replay` converts a shared recipe JSON into a local bench manifest and checks both source and tool hashes before launching Chromium. Use the exact `receipt.recipe` fields from [the six supplemental trials](supplement.jsonl). To retain a download, add a new, unused `saveAs` path to the job in the manifest. Use `node "$b/verify.mjs" $inputStl $savedStl` for separate affine readback. The browser never automatically repairs files.

- **OpenForge fault injection and recovery:** removed exactly the final triangle on a temporary copy, corrected the STL count, left the opening. Manifold rejected it as not manifold (501 ms); neither a download nor a receipt link was published. Both inputs were rehashed. In the same tab the intact floor intersected the earlier common box in 862 ms: 144 mm³, consistent with the earlier subtraction (91,875.295 − 91,731.295).
- **Shared CQIndustry frame, not BA-147:** 180 × 100 × 43.875 mm cap, minimum (−90, −50, 8.125). Intersect, union and subtraction took 1,046 / 978 / 975 ms and produced 128,892 / 69,588 / 69,552 faces. Readback intersection plus subtraction differed from measured source volume (21,177.845802 mm³) by less than 0.000009 mm³. The cap spans the complete upper half-space of this particular model; intersection reproduced the previous plane result's face count and volume but not its file hash. This is a new Boolean test, not another plane trial.
- **Exact BA-272 representative, Smithsonian Institution Cosmic Buddha 150k scan:** scale by 0.03 and ground at Z = 0, no repair. All 150,000 triangles and 75,002 distinct vertices retained, output height 45.441261 mm, 325 ms click to ready. The original and output passed the independent edge and signed volume checks. This verifies one file only, not the whole Smithsonian collection or printability.

All successful supplemental STLs passed serialized readback. The numbers are single-run measurements on the same Linux browser setup, not slicer, self-intersection or print tests. No third-party model is bundled.
