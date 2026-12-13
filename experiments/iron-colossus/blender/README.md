# Iron Colossus • Blender laboratory

Private, local processing experiment, not a production export path. Use a trusted
Blender 4.x executable (tested 4.5.17 Linux x64) and Python 3.10+. No pip modules,
add-ons, sockets, Blender project files or external downloads. From a checkout:

```powershell
$env:BLENDER = 'C:\Program Files\Blender Foundation\Blender 4.5\blender.exe'
$lab = 'experiments/iron-colossus/blender'
python "$lab/test_worker.py"
python "$lab/run.py" "$lab/example.json" examples/iron-foundry/ruin-and-pier.stl "$env:TEMP\colossus-example"
```

For Unix use `export BLENDER=/path/to/blender`, `python3`, and an unused result path.
Use an isolated checkout under A:\Projects on Windows. Never point this at an
installation, a writable network share or a directory modified by another process.
Windows invocation has not been exercised. See RESULTS.md for the measured cases.

## Contract

- `python run.py JOB.json SOURCE.stl NEW_DIR [--operand B.stl] [--timeout 300] [--threads 2]`.
  Input is binary STL, unitless numbers interpreted as Z-up mm, no scaling by scene units.
  Supply the entire lowercase source SHA-256 and ordered operations as in example.json.
  Use `(Get-FileHash -Algorithm SHA256 path.stl).Hash.ToLowerInvariant()`. The job
  accepts no executable code or paths. The operator must supply the paths separately.
- `{"op":"transform","matrix":[1,0,0,1,0,1,0,2,0,0,1,3,0,0,0,1]}`:
  affine 4×4 row-major, column points. This example translates by (1,2,3).
  Compose rotation and scaling externally. Reflections reverse winding. Float32
  host coordinates; geometry is not quantized to a preview grid.
- `{"op":"component","index":0}`: loose parts ranked by descending polygon count,
  then first bounding-box corner and Blender name. Reproducible for the same
  pinned Blender build and source; indices are not stable IDs across edits.
  Inspect `shellPolygonCounts` before assuming which part was selected. A loose
  part can be an inner cavity. Selection is not a semantic classification.
- `{"op":"cut","point":[0,0,8.125],"normal":[0,0,1]}` keeps n·(x−p) ≥ 0.
  Implemented via Blender Exact Boolean intersection with an oversized oriented
  box enclosing the projected source, not a cap fan. `{"op":"ground"}` brings
  minimum Z to zero. `{"op":"crop","min":[0,0,0],"max":[50,40,12]}` uses
  the same solver with an axis-aligned box. Use sensible local coordinate ranges.
- `{"op":"union","toolSha256":"…"}` (also `subtract`, `intersect`) references the
  second file in the same coordinates. One tool per job. For a different pose,
  stage a prior transform job and link its digest in the next receipt.
- `{"op":"orient"}` explicitly recalculates face normals on a closed-edge copy.
  No automatic fill, scale inference, tolerance weld, simplification or self-repair.
  Do not use on nested shells without reviewing cavity orientation.
- Optional top-level `"inspectOnly":true` suppresses STL export. If Blender discards
  facets, only a bare inspection (no edits, no render) can fall back to an exact
  float32 coordinate-indexed NumPy audit of every original triangle. Editable
  imports and exported reimports fail on changed counts. An optional top-level
  `"render":true` requests a Cycles CPU orthographic PNG of the processed mesh.
- `--repeat N` benchmarks identical non-render jobs within one Blender process,
  resetting the scene and reopening the snapshot each time. Keeps only the last
  candidate and reports every trial's time/digest. No long-running service.
  The default one-job process isolates failure, memory and cancellation.

## Acceptance and failure boundaries

The launcher snapshots and hashes inputs into a private staging directory, runs
a trusted local worker with factory settings and autoexec disabled, and only
publishes a new directory after successful process exit. Timeout applies to the
whole Blender process (including repeats), not snapshot copying. Nonzero exit,
Ctrl+C or timeout means no candidate; fix the recipe or source and rerun in a
fresh directory. Logs for failures go to stderr. Do not treat this as a sandbox
for hostile files: use machine-specific RAM/disk controls before admitting
untrusted files. A crash or hard kill of the launcher can leave temporary files.
Raw fallback, sorting, Blender edit mode, exact CSG and rendering need extra memory.

The receipt includes the recipe, version, SHA-256 and Foundry-style derived ID,
counts, bounds, edge diagnostics, signed volume, operation and round-trip times,
and Linux process high-water RSS. Keep creator/source/terms and the original
asset catalog keyed by source digest separately. Trial RSS is cumulative per
process, not incremental. No Windows memory figures claimed.

An export must have nonempty geometry, finite values, no zero-area triangles,
two opposing face incidences per edge and positive aggregate signed volume.
The worker reopens the binary result and repeats those checks, comparing facet
count and bounds. Not a self-intersection, vertex-fan, semantic Boolean,
per-shell orientation, structural, printability, or nozzle check. Verify the
intended shape visually and run production validators, slicer and physical tests
before promoting any candidate. Neither the existing Foundry nor tile gates
are relaxed; no proxy is accepted in lieu of a hash-pinned original by design
(the caller must bind the correct source digest).
