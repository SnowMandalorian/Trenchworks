# Siege Lines — Wave 01 (asset candidate handoff)

Owner-requested original trench scenery, 28–32 mm. A downloadable archive delivered in the assignment conversation contains 16 distinct designs, 20 STLs, 20 actual mesh renders, 2 illustrative tile layouts, source/generate.py, source/render.py, source/verify.py, requirements.txt, manifest.json and references. This branch now contains the original geometry generator, delivered manifest, verification script, pinned Python dependencies and handoff. The large STL binaries, rendering script, contact sheet, and tile images remain in the separate owner archive.

Assets: Sapper's Parapet, The Breach, Last Stand Corner, Splintered Revetment, Broken Duckboards, Sapper's Dugout Portal, Quartermaster's Cache, Empty Bedroll Station, Sump Pump No. 4, Pressure Manifold, Shattered Ash, Shellfall Rubble, Silent Telephone Post, Bent Iron Repair Wall, Memorial of the Fallen, Cold Field Stove. Four 0.2-mm-oriented variants (parapet, revetment, duckboards, portal) adapt geometry detail rather than scaling. All original; no third-party meshes.

All 20 binary STL round-trips passed watertightness, consistent winding, positive volume, one component, nondegenerate faces, Z=0 and <=180,000 triangle checks. Actual WASM import, save/reopen, hybrid/fused export, slicer, explicit self-intersection and physical tests remain pending. All contain some steep downward-facing area; never override the existing fused guard. Standalone slicer review recommended first. Exact cross-platform reproducibility and 0.2/0.4 nozzle fidelity unverified.

Read AGENTS.md, profile.ts, placement.ts and the #32 branch's importProp.ts / ImportPanel.tsx; reviewed PRs #7, #12, #16, #27, #32, plus Eva's orchestration register. Grimforge Wave 3 private package may overlap; Eva should check before palette registration.

Integration:
- Extract the owner-delivered Siege-Lines-Wave-01.zip into a temporary directory and inspect manifest.json and the clay previews. Import stock longest dimension, -Z mounting face, candidate zone. Keep each mesh below importer 24 MiB/180k limits.
- Keep assets opt-in initially; avoid inline imports of large binary assets and avoid uncoordinated changes to shared ImportPanel.
- Regenerate with python source/generate.py, python source/render.py, python source/verify.py (requirements supplied). Full generation may take several minutes; --only writes a partial manifest.
- Verify actual Manifold import, legal anchors/rotation, collision, save/reopen, independent prop output, fused guard and hybrid seat/locator export; run locked pnpm test/build. Use slicer previews for both A1 nozzle profiles and check relief/bridges; do not claim physical success.
- Test Shattered Ash and Cold Field Stove first, then parapet, timber and portal. The two layouts are actual asset meshes on simplified tile proxies with rectangular fit checks; not loadable project files or production tile exports.
- Next artistic improvements: masonry joints and chipped tracery, thinner but printable detail, more distinctive metal wear, stronger occupation storytelling, reduced mesh complexity with verified topology.

No application code or installed build changed. Draft source and handoff only; Eva owns integration. The full pack is delivered separately in the owner conversation.
