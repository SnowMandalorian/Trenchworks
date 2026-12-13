# Siege Lines production qualification

> Historical handoff. For the installed Windows release, current limits and workflow, see [Production](PRODUCTION.md).

Isolated from release baseline 70d9c5af2f1b179c930c309b00fc2e8c7d537570. No app source or geometry thresholds changed. Original generators preserved. Candidate status until actual reports and slicer/physical tests are reviewed.

## Reproduction
Install the locked Python requirements for each collection and pnpm install --frozen-lockfile. Run scripts/prepare-siege-lines.py (xvfb-run on Linux), then pnpm exec tsx scripts/qualify-siege-lines.ts scenic. Complete tiles: mkdir -p examples/siege-lines-tiles/{stl,previews,validation}; run their source/generate.py, verify.py, render.py; then pnpm exec tsx scripts/qualify-siege-lines.ts tiles and python scripts/compare-siege-lines-mating.py.

The scenic runner tests stock size, primary documented placement zone, legal anchors and rotations, collision rejection, production serialization and restoration, fused and hybrid guards, and raw STL support-free validator independently. Failures are written per asset and cause a failed promotion gate, while artifacts are uploaded even on rejection. This is engine-level execution, not a full browser UI test of every item. Standalone guard rejection is not proof that the object cannot be printed with supports. No geometry guard is bypassed.

The full tile runner invokes original generators, topology and analytical mating/socket verification, actual binaryStl verifyStl and real application reference export. Compare actual seam polygons and socket end caps. Four stock tiles must use a distinct complete-tile lane, not Import Prop; preserve stock dimensions, Z-up, and rotation. Slicing and physical magnet fit remain required. A rendered image does not prove support-free printing.

## Optimization and correction
Keep originals and hash them. Rounded bags, pipework, plank underside and protruding rim details can trigger the strict downward-face guard. Use per-asset evidence to target corrections; avoid global scaling or simply removing relief. Any corrected version must separately pass exact topology, standalone, fused, hybrid and visual comparison. No corrected variants are claimed in this initial qualification harness. Keep both nozzle designs distinct. Do not promote assets based on the aggregate release smoke test.

## Executed evidence (2026-12-11)

- Original scenic qualification, [run 48821515595](https://github.com/SnowMandalorian/Trenchworks/actions/runs/48821515595): all 20 imported at stock size, placed in their primary zone, and restored. All 20 were rejected by fused, hybrid and standalone support-free checks. The failed workflow is the expected truthful promotion gate, not an importer failure. [Generated STL meshes, rendered thumbnails, project files and per-asset report](https://github.com/SnowMandalorian/Trenchworks/actions/runs/48821515595/artifacts/16542607081).
- Complete tile job, [run 48822403729](https://github.com/SnowMandalorian/Trenchworks/actions/runs/48822403729): all four reproduced original hashes; actual application binary validator passed; every edge and socket cap polygon matched a production Straight reference exactly (reported 0.0 mm² symmetric difference). Analytic topology and wall clearance checks passed. [Four STLs, source, reports, 10 renders and reference exports](https://github.com/SnowMandalorian/Trenchworks/actions/runs/48822403729/artifacts/16542403475). Clean-room generator required adding missing SciPy and NetworkX dependencies; no geometry thresholds changed.
- Corrected duckboards, [run 48823448812](https://github.com/SnowMandalorian/Trenchworks/actions/runs/48823448812): both independently regenerated meshes passed all six stages, including actual fused and hybrid export. 0.4 mm: 20,234 triangles versus 70,232 (71.19% reduction); 0.2 mm: 36,390 versus 87,108 (58.22% reduction). [Candidate STLs, renders, persisted projects, actual fused/hybrid outputs and results](https://github.com/SnowMandalorian/Trenchworks/actions/runs/48823448812/artifacts/16542109410). Original variants remain untouched. 
- See `siege-lines-qualification-results.json` for the 22 exact stage records extracted from completed Actions logs.

## Integration handoff

1. Keep original scenic pack preview/import-only or explicitly mark blocked support-free export. Preserve guard and stock scale. Do not advertise any of the 20 original variants as qualified for support-free printing.
2. For the two corrected duckboard candidates, inspect clay renders, obtain owner aesthetic approval, slice both actual exported paths on the A1 and print a representative sample. Consider these IDs separate variants; do not replace originals automatically. Earth-backed relief intentionally removes underside voids and side facets are visible. Both corrected files pass numerical validation, but physical quality is unverified.
3. For the four full tiles, load as dedicated stock-tile assets in a future isolated application task. Never pass them through the regular prop import cap or rescale. Keep Z-up, 120 × 120 mm footprint, 58 mm opening, official sockets and bottom chamfer. Dedicated editor loading/rotation/persistence, actual board assembly and export remain outstanding; the standalone files are ready for slicer tests.
4. Print one complete tile, check eight magnet recesses and mating seams, use a 32 mm base to evaluate floor stability, then consider batch printing. The numerical wall clearance only measures Z9–39 mm, not floor stability. A slicer/toolpath inspection and physical verification remain required.
5. Retain the original 20 variants and prioritize further artist-led corrections, especially pipework and sculpted overhangs. This pass tested all 20 but remade only two. Prefer localized chamfers and support wedges where possible; avoid filling every cavity indiscriminately. 
6. Artistic review of the complete tiles: Shellfall Passage and Dugout Watch have stronger focal points; repetitive sandbag rows, coarse relief and uniform silhouettes are below the desired premium level. The protected mating strip must remain flat. Do not claim final aesthetic acceptance.

No application source, production settings, or other agent branches were modified. The correction lane and production workflow use independent generation and actual tests. The scope is geometry-engine qualification at selected stock configuration, not exhaustive UI, slicer, or physical qualification.
