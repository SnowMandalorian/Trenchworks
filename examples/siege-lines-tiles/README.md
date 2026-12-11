# Siege Lines / Complete Trench Tiles — Wave 01

Four original full-size standalone straight trench tiles, designed as integrated relief sculpts rather than loose props. All dimensions are Z-up millimeters. Each STL can be opened directly in a slicer at 100% scale, flat underside down. 0.4 mm nozzle is the design target; 0.2 mm slicing is unverified. The models are solid enclosed geometry; configure infill in the slicer. No physical printing or slicer verification was performed.

| Model | Theme |
|---|---|
| The Sapper's Line | Timber revetments, irregular sandbag relief, duckboards |
| The Iron Drain | Corrugated revetments, repaired metal panel relief, side drainage channel |
| Shellfall Passage | Craters, ruined revetments, broken boards, rubble and a shattered tree stump |
| The Dugout Watch | Blind timber portal relief, raised bombproof roof, staggered duckboards |

## Reproduction

Use Python and `source/requirements.txt` (recorded environment versions). Run from the package root:

```
python -m pip install -r source/requirements.txt
python source/generate.py
python source/verify.py
python source/render.py
```

`generate.py --only timber|iron|breach|dugout` can regenerate an individual tile. `verify.py` reads the actual binary STLs and rewrites `manifest.json` and `validation/results.json`. Renders show the actual mesh. The assembled preview positions the four STLs in a 2x2 layout; it does not claim production application import. Fonts used for preview labels are DejaVu Sans; the renderer may need equivalent font paths on Windows.

## Geometry and integration

Based on Trenchworks `AGENTS.md`, `src/geometry/profile.ts`, `src/geometry/buildTile.ts`, `src/geometry/binaryStl.ts` and `src/editor/placement.ts`, main baseline accessed 2026-12-10. Straight footprint 120 x 120, 58 mm opening at seams, 4 mm nominal floor, Z=40 mm nominal berm, 0.4 mm bottom chamfer, protected 5 mm edge strips and 8 mm relief transition. All eight socket outlines use the same 49-point 270-degree circle plus tangent roof apex as the repository, depth 2.3 mm. Each full tile includes detailed relief with no extra loose parts. The actual boundary polygons and socket end caps were checked against the analytical contract after float32 STL serialization. The models pass the repository's documented normal threshold numerically; its JavaScript validator itself was not executed. Internal clear width at wall heights Z9–39 conservatively exceeds 40 mm in all four models. Floor rubble and raised planks still need physical miniature stability testing. Geometry is support-free-oriented, not sliced.

These are complete tile models (~187k triangles each), not regular imported props (the prop import cap is 180k triangles). Do not use Import Prop or scale the models to fit a prop footprint. Eva should add a dedicated optional stock tile asset lane with correct physical metadata, separate from current parametric geometry and existing editable project files. Mesh-only stock tile placement, rotation and export can be supported separately from sculpt editing; later, the analytical surface sculpting algorithms can be ported to the existing geometry worker to support parameterized editing. Preserve current validators, mating interfaces, saved project schema compatibility, magnet sockets and hybrid rules. No changes to the application, protected branches or installed build were made. No exact production-app import/export, self-intersection checker, slicer preview, actual nozzle printability or magnet fit test was performed. No corner/junction geometry in this wave. Artistic limitation: heightfield relief has no real undercut; sandbags and portal are backed by terrain, not free-standing meshes or an open dugout. The next wave should emphasize larger unique silhouettes, sharper material separation and true 90-degree corners and junctions.
