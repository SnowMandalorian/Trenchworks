# Assembled Windows Studio synthetic Join control

Source-only qualification branch. Do not port the test preload into a
normal Studio preview. Freeze root dependencies, generate an isolated copy
of current Studio sources, type-check/build it with normal Vite config, then
use prepare_studio.py to stage the original shell with a fixture-only preload.
The script reads the existing Windows host-only launch.cjs into an engine
module; the actual Job Object, native solver, hash checks, receipt and guarded
NTFS save are unchanged. Viewport/worker/Shelf/Table are the actual app, not a
test HTML replacement. No replacement/geometry is returned through renderer IPC.

The only accepted inputs are two analytic, fixed source digests in order and
at pre-baked world-space identity transforms. Tests import and select both
sources in Studio, exercise wrong poses, get a research receipt, and either
save or change a pose during a pending save. The chooser is injected at the
host dialog boundary and can only return the one helper-owned fixture path.
This does not test choosing arbitrary destinations, arbitrary Blender meshes,
artist files, large shapes, rendering performance or printability. The lab
makes no changes to product defaults or owner data; no runtime STL artifact
or package is published. The NTFS helper verifies exact bytes and no replace.
Killing the entire app asynchronously and real chooser remain unqualified.
