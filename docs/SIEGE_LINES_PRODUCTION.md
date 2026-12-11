# Siege Lines production qualification

Isolated from release baseline 70d9c5af2f1b179c930c309b00fc2e8c7d537570. No app source or geometry thresholds changed. Original generators preserved. Candidate status until actual reports and slicer/physical tests are reviewed.

## Reproduction
Install the locked Python requirements for each collection and pnpm install --frozen-lockfile. Run scripts/prepare-siege-lines.py (xvfb-run on Linux), then pnpm exec tsx scripts/qualify-siege-lines.ts scenic. Complete tiles: mkdir -p examples/siege-lines-tiles/{stl,previews,validation}; run their source/generate.py, verify.py, render.py; then pnpm exec tsx scripts/qualify-siege-lines.ts tiles and python scripts/compare-siege-lines-mating.py.

The scenic runner tests stock size, primary documented placement zone, legal anchors and rotations, collision rejection, production serialization and restoration, fused and hybrid guards, and raw STL support-free validator independently. Failures are written per asset and cause a failed promotion gate, while artifacts are uploaded even on rejection. This is engine-level execution, not a full browser UI test of every item. Standalone guard rejection is not proof that the object cannot be printed with supports. No geometry guard is bypassed.

The full tile runner invokes original generators, topology and analytical mating/socket verification, actual binaryStl verifyStl and real application reference export. Compare actual seam polygons and socket end caps. Four stock tiles must use a distinct complete-tile lane, not Import Prop; preserve stock dimensions, Z-up, and rotation. Slicing and physical magnet fit remain required. A rendered image does not prove support-free printing.

## Optimization and correction
Keep originals and hash them. Rounded bags, pipework, plank underside and protruding rim details can trigger the strict downward-face guard. Use per-asset evidence to target corrections; avoid global scaling or simply removing relief. Any corrected version must separately pass exact topology, standalone, fused, hybrid and visual comparison. No corrected variants are claimed in this initial qualification harness. Keep both nozzle designs distinct. Do not promote assets based on the aggregate release smoke test.
