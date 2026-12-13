# Iron Foundry — engineering verification

> Historical handoff. For the installed Windows release, current limits and workflow, see [Production](PRODUCTION.md).

Tested on Windows with Node 22.24.0, pnpm 12.29.0, Chromium 160.0.8195.19 and the locked Manifold 3.5.1 build. See the [operating guide and integration contract](IRON_FOUNDRY.md). All evidence below concerns digital checks only.

![Blender clay render of the actual exported mesh](../examples/iron-foundry/clay.png)

## Baseline and repeatability

The original main checkout at fa7c80f7dfee22c910e5b923e3dca6ad6bf28827 passed 46 of 47 tests. Its Cross hash assertion failed on Node 22 and 24. The expected values matched 28ac242, immediately before #22 beveled the exposed-floor cutter. Rebuilding both historical commits with the same locked dependencies reproduced the difference. The new branch and untouched main have identical output hashes on Straight, Corner, T-Junction and No Man’s Land. Only the first three expectations needed updating. The [recorded hashes](../examples/iron-foundry/baseline-hashes.txt) include the original expectations. Run `node --import tsx scripts/iron-hashes.mts` in a full-history clone with tar, before the production build. It extracts committed sources under dist/compare-*.

| Verification | Result |
|---|---|
| Frozen install and production build | Passed. Vite reports large Three.js bundles and externalization of node:module in Manifold. Real workers loaded in Chromium. |
| pnpm test with regenerated fixtures | 58 passed. Includes Straight with boards vs rotated Corner without, socket outlines and depth, seed 55 wear 1 fused and split, Cross regressions, persistence, cutting, Booleans, history, winding, crossing, malformed inputs and support modes. |
| Browser | [Production Foundry log](../examples/iron-foundry/browser.txt) and [inspection screenshot](../examples/iron-foundry/inspection.png). Batch with duplicate, shell extraction, base removal, rotation, scaling, close and reopen, placement, save and reopen, archive restore, identical re-export, freeform, full-tile import and all demo ZIP STL members verified. |
| Existing production browser suites | Cross, four scenic samples, generated Siege Lines catalog, Iron Frontier six-mesh assembly, board seams, unified editor with GLB and STL and Tile Studio, project save and restore all passed. |
| Independent Blender 5.3.1 | [BVH report](../examples/iron-foundry/blender.json) for the fused 19,872-face STL. Zero boundary, non-manifold, winding or non-adjacent intersection candidates. [Orientation test](../examples/iron-foundry/blender-orient.json) on a separate copy preserved signed volume and face count with 0 mm sampled vertex deviation. |

The Relay Works example measures 120 × 120 × 60.1025 mm including the wall. Fused SHA-256 is `e6d1795b186f2d689c1f088ee617606e614dbc80876e3d9282834d0b6522851c`. The guided editor project rebuilds the same STL bytes. Strict split outputs have 16,912 base triangles and 3,940 detail triangles across seven packed shells. All eight separate STL members also passed the strict binary verifier on this composition. ZIP timestamps are normalized for reproducibility.

## A1 slicer check

Local Bambu Studio CLI, stock PLA Basic profiles with inherited settings resolved, 15% infill. Each generated 3MF contained a toolpath. Preset names, source hashes and support flags are recorded in each report. No plate returned a warning message. The fused run contains bridge moves. Inspect these before printing. Estimates are slicer predictions.

| Geometry | Nozzle / layer | Supports | Layers | Time | Mass |
|---|---|---|---:|---:|---:|
| [Fused](../examples/iron-foundry/slice-fused.json) | 0.4 / 0.20 mm | Off | 301 | 3 h 07 min | 115.5 g |
| [Hybrid base](../examples/iron-foundry/slice-base.json) | 0.4 / 0.20 mm | Off | 203 | 2 h 47 min | 111.4 g |
| [Hybrid detail](../examples/iron-foundry/slice-detail.json) | 0.2 / 0.10 mm | Off | 207 | 1 h 19 min | 5.7 g |

### Physical checks still required

Review overhangs, layer starts, bridges, tiny gaps, first-layer contact and nozzle-specific line widths on the actual machine profile. Print the Straight and rotated Corner at 100% and verify the seam above the 0.4 mm chamfer. Check all eight magnet seats, intended retention and polarity. Walk a real 32 mm base through the trench and test floor stability. Dry-fit a detailed part in the recessed base before printing the whole plate. Review wall strength, delamination, surface quality and small details. No automatic printer communication, physical print or owner signoff occurred.

## Imported collections

The [20 original results](../examples/iron-foundry/original-stages.json) reproduced #42. Every mesh imported, placed and restored. All failed fused, hybrid and standalone strict validation. All 20 were closed and had steep faces. The generator counts only faces above 0.25 mm. The production threshold checks vertices above 0.0001 mm with a normal tolerance of 0.0002. Original 0.4 and 0.2 mm duckboards had 10,966 and 13,436 steep faces by generator criteria, 12,015 and 14,492 by production criteria. Undercuts below planks, rounded rims and similar details can be watertight yet fail. Hybrid also requires an orientation with real contact that passes the same guard. Both [earth-backed corrections](../examples/iron-foundry/corrected-stages.json) passed all six stages. They replace underside voids with continuous material and retain top relief. This is an artistic geometry change that needs owner review.

See the [individual measurements](../examples/iron-foundry/profile.json) for 26 regenerated STLs. All four complete tiles had 187,182 faces, each 3,369,300 indexed bytes. Decode took 263–269 ms and inspection 281–328 ms for these tiles on Node, with 181 MiB peak RSS for the full sequential process. Actual Chromium Shellfall Passage selection through preview took 1,355 ms in one run. Strict re-export passed at native size. This supports a separate staged route above the guided 180k limit. The 250k ceiling is an engineering budget, not a guarantee for arbitrary topology, browser memory or concurrent scenes. No general enlargement of the 24 MiB file cap.

### Catalog performance

[Chromium IndexedDB benchmark](../examples/iron-foundry/catalog.json), median of seven runs per operation. The dataset uses five repository models with distinct header bytes and metadata. Each sample of five meshes totals 155,420 bytes. Values exclude UI rendering, WASM and initial population. The geometry test reads and verifies each blob and decodes fresh meshes. OS and browser caches can still be warm. The in-memory test explicitly keeps an LRU alive. The application currently scopes it to a single worker job.

| Rows | Read all metadata | Build search index | 100 searches | Read + decode five | 500 cached accesses |
|---:|---:|---:|---:|---:|---:|
| 100 | 3.9 ms | 0.1 ms | 1.1 ms | 6.0 ms | 0.1 ms |
| 500 | 17.2 ms | 0.1 ms | 5.6 ms | 5.7 ms | 0.1 ms |
| 1,000 | 35.8 ms | 0.3 ms | 10.6 ms | 6.3 ms | 0.1 ms |

This does not establish capacity for 1,000 large architectural models. Benchmarking also removed one blob in a disposable database and verified missing-file detection.

## Reproduce on Windows

From the repository root in PowerShell, use the locked Python dependencies in an isolated environment. The optional generated assets are local only. Omit generation for a minimal build, which skips two conditional duckboard tests and lacks the generated catalog smoke fixture.

```powershell
pnpm install --frozen-lockfile
python -m venv node_modules/.scenic
$py = 'node_modules/.scenic/Scripts/python.exe'
& $py -m pip install -r examples/siege-lines/source/requirements.txt -r examples/siege-lines-tiles/source/requirements.txt
& $py scripts/prepare-siege-lines.py
& $py scripts/generate-siege-lines-duckboards.py
New-Item -ItemType Directory -Force node_modules/.tiles/stl
Copy-Item -Recurse examples/siege-lines-tiles/source node_modules/.tiles/
& $py node_modules/.tiles/source/generate.py
pnpm exec tsx scripts/qualify-siege-lines.ts corrections
# Expected nonzero promotion gate on the originals. Inspect qualification/scenic/summary.json.
pnpm exec tsx scripts/qualify-siege-lines.ts scenic
node --expose-gc --import tsx scripts/iron-profile.mts
node --import tsx scripts/iron-foundry.ts
pnpm test
pnpm build
pnpm preview --port 4286 --strictPort
```

Use a second terminal. The browser harness accepts an externally installed Playwright module. Its catalog benchmark uses a separate local Vite server on 4287. Set IRON_METRICS and IRON_SHOTS only to regenerate the checked-in evidence.

```powershell
npm install --prefix node_modules/.qa playwright
node_modules/.qa/node_modules/.bin/playwright.cmd install chromium --only-shell
$env:PLAYWRIGHT_MODULE = ([Uri](Resolve-Path node_modules/.qa/node_modules/playwright/index.mjs).Path).AbsoluteUri
$env:TRENCHWORKS_URL = 'http://127.0.0.1:4286/'
$env:BATTLEFIELD_URL = $env:TRENCHWORKS_URL + 'src/battlefield/index.html'
$env:IRON_TILE = 'node_modules/.tiles/stl/sl-tile-breach.stl'
node tests/iron-catalog.browser.mjs
node --import tsx tests/iron-foundry.browser.mjs
foreach ($test in 'tileShapesCross.browser','visual/scenic-palette','visual/siege-lines-catalog','battlefield-frontier-browser','battlefield-browser','visual/unified.browser','visual/project-file.browser') {
    node --import tsx "tests/$test.mjs" $env:TRENCHWORKS_URL
}
```

Optional independent checks use an isolated Blender background process and the default Windows Bambu Studio installation. Substitute the local Blender executable. Use new output paths, since the Blender bridge rejects overwrites. The slice script exports to a temporary directory, extracts metadata and discards the local toolpath.

```powershell
$example = 'examples/iron-foundry'
& D:\blender.exe --background --factory-startup --disable-autoexec --python-exit-code 2 --python scripts/iron-blender.py -- "$example/foundry-strict.stl" check.json --orient oriented.stl --render clay.png
python scripts/iron-slice.py "$example/foundry-strict.stl"
Expand-Archive "$example/foundry-hybrid.zip" plates
python scripts/iron-slice.py plates/foundry_base_04mm.stl
python scripts/iron-slice.py plates/foundry_props_02mm.stl --detail
```
