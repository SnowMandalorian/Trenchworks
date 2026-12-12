# Iron Colossus: three studies in miniature

An isolated visual stress test, **not** a new production import mode or a qualified STL set.
The shareable code contains a public source locator and no artist meshes, renders or private paths.
Render into a directory outside the repository. Keep the generated files private.

## Rebuild privately

Use Blender 4.5.17 LTS with bundled NumPy. Extract the original files under a dedicated
local input folder, using the filenames in [sources.json](sources.json). A 12-character digest
followed by a hyphen is also accepted as a filename prefix. Keep the exact Poly Haven 1K glTF
header next to its binary; textures aren't needed. There is no automatic fetching. Match SHA-256,
not just the filename. The sources are 24 binary STLs and one glTF mesh. A re-upload or an
unavailable source may prevent reconstruction. Don't substitute lookalikes.

PowerShell, from this folder (adjust the two paths to your existing private collection and a fresh
output directory; make Blender available on PATH):

~~~powershell
$inputs = 'A:\Projects\PrivateTerrain\originals'
$output = 'A:\Projects\PrivateTerrain\colossus-run-01'
foreach ($study in 'cathedral','necropolis','timber') {
  blender -b -t 6 --factory-startup --python-exit-code 1 -P .\compose.py -- --sources $inputs --output $output --scene $study --size 1280 --samples 8
  if ($LASTEXITCODE -ne 0) { throw "Render failed: $study" }
}
py -3.11 -B -m unittest -v
py -3.11 verify.py $output --sources $inputs
py -3.11 gallery.py $output "$output\Three-studies.pdf"
~~~

Only the optional PDF step needs ReportLab. Append --save to the Blender command for editable
compressed .blend files, or --view hero to scout a single angle. Use a separate new output folder
for each run. The full-run audit checks all nine outputs, SHA-256, image sizes, scales, placement
counts, positive-determinant affine matrices and imported-versus-original face counts. A changed
pose count needs an intentional update to the expectations in verify.py. The audit does not
assess the artistic quality, contacts or printability. The PDF bars represent 32 scene millimetres
in the hero camera's orthographic image plane, not a physical print scale or the height of the
deliberately monumental statue. Cross-platform rendering need not be bit-identical.

## Construction and boundaries

- **The Forsaken Cathedral:** Three matching ruin levels share their original coordinates
  and a single scale, with a lower return wall and a second arch across the aisle. A Lincoln
  scan stands on the recessed knotwork between the torn iron foreground and the pale tower.
- **The Iron Necropolis:** A circular power station and spiral stair tower flank a lower
  ruined wall. Transverse steel frames and tipped scenery draw the eye to a lone red container.
- **The Mud-and-Timber Front:** Reuse broken Ratty Docks sections flat as rough decking and
  rolled upright as cladding. Rotate individual boards for the walk and braces. The split
  Trenchline wall and fallen deadwood frame it. This is a partial setting: no separately sourced
  craters or sandbag arrangement. The muted ground is a display mount, not sculpted mud.

Blender imports full sources for display, links shared mesh data across placements, and uses
Cycles CPU, AgX, seed 79, studio lighting and render-only shader coloration and bump. No AI
images, generated scenic geometry, replacements, simplification or remeshing. Only the neutral
exhibition base, inlay and backdrop are new supporting geometry. Each private scene JSON records
camera vectors and spans, source digests, instance materials, and 4×4 row-major transforms acting
on column vectors. Z-up world coordinates are millimetres. Artist STL coordinates are unitless;
scales are visual staging decisions. The trunk uses the exact locked glTF buffer converted first
from (x,y,z) to (x,-z,y) in metres and then scaled for the miniature. Its placement is **not** an
STL backend job. STL placements follow the Colossus v1 affine recipe; apply them to verified
originals, never to the rendered Blender meshes.

The Blender importer drops some duplicate or degenerate faces. Check each source's
face_count_delta. Objects overlap, some props are partially buried, and contact and support
are not solved. Production geometry validators, chassis rules and export paths are unchanged.
No fused assembly, watertightness, slicer clearance, physical printing, or Windows run is claimed.

## Attribution

- Terrain4Print: [Gothic sci-fi ruin](https://www.thingiverse.com/thing:4907352)
  and [Trenchline](https://www.thingiverse.com/thing:4581049), noncommercial share-alike per archives.
- Devon Jones / OpenForge: [Ratty Docks](https://www.thingiverse.com/thing:2283638)
  (CC BY-SA 3.0), Cut Stone, doorway, Tudor timber and stone components. See each exact repository
  URL in the manifest for the relevant collection, not a blanket grant to redistribute.
- [Saint Hugh](https://threedscans.com/lincoln/saint-hughs/), historic sculpture,
  artist unknown; digitization Oliver Laric / Lincoln 3D Scans.
- [CQIndustry](https://github.com/medicationforall/cqindustry) by medicationforall (Apache-2.0).
- [Dead Tree Trunk](https://polyhaven.com/a/dead_tree_trunk) by Rob Tuytel / Poly Haven (CC0).
