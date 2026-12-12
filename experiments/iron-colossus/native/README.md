# Iron Colossus: local native geometry trial

This is an **experimental offline CLI**, not a replacement for the desktop app or
its geometry validators. The numerical kernel is native C++ Manifold via its
Python bindings; NumPy does bulk indexing and STL I/O. No server, network calls
at runtime, automatic repair, reduction or interactive preview. The source file
and optional tool are never overwritten. Use only material you may process.

## Reproduce

In an isolated Windows checkout, from this directory (PowerShell):

```powershell
py -3.12 -m venv "$env:TEMP\colossus-venv"
$py = "$env:TEMP\colossus-venv\Scripts\python.exe"
& $py -m pip install --only-binary=:all: -r requirements.txt
& $py test_native.py
& $py native.py --scan ../../../examples/iron-foundry/ruin-and-pier.stl
& $py native.py ../../../examples/iron-foundry/ruin-and-pier.stl example.json "$env:TEMP\wall-test.stl" --timeout 60 --max-rss-mib 1500
& $py stream_control.py
```

Use a **new filename** on a filesystem supporting hard links, e.g. NTFS.
On Linux use Python 3.12 and the equivalent venv/bin/python. Tested on Linux
only. Windows wheel availability, path/storage policies, antivirus contention,
TBB scheduling, memory use and performance on the owner's PC are unverified.
Use a separate environment and run the controls first. Optional external tests:

```text
python benchmark.py --modes scan <inspection-only.stl>
python benchmark.py <permitted-asset.stl> [<another.stl> ...]
python fixture_csg.py <circle_floor_1.stl>
```

The benchmark runner uses temporary outputs, checks source and published output
hashes and writes one JSON line per case including rejected jobs. It always scans
first. On permitted assets, the default cases are (x+10,-y,z) with and without
topology checks, positive half above Z midpoint, crop to the lower X half of the
measured bounding box, and extract largest solid. Each case starts from the
original, not the preceding output. The separate CSG fixture uses a measured
8 × 9 × 5 mm test block with its low corner at (46,45,-3) on the OpenForge floor;
all three volumes are checked within 0.01 mm³. stream_control.py needs about
500 MB temporary space for two files of repeated triangles, **not** a solid.

## Contract and safeguards

Pass local paths as CLI arguments, not in the recipe. Use --scan for binary
length, finite normals/vertices, raw SHA-256, axis-aligned bounds and exact
zero-area count only. No topology claim. Edit jobs take source, UTF-8 recipe
and new output path, optionally --tool other.stl. Recipe v1 requires the
lowercase 64-hex sourceSha256 and ordered operations. Unknown fields, singular
matrices, stale input hashes, bad indices and empty results are errors.
Coordinates are mm, Z up; STL has no intrinsic unit, so confirm actual scale.
Replace a hash below with the digest from --scan.

- `{"op":"transform","matrix":[1,0,0,10,0,-1,0,0,0,0,1,0,0,0,0,1]}`: row-major 4×4 affine, column vectors; negative determinant reverses winding.
- `{"op":"component","index":0}`: descending signed volume, then bounds, zero-based. Internal cavities follow the enclosing component per kernel. Reconfirm tied ordinals if changing kernels.
- `{"op":"cut","normal":[0,0,1],"point":[0,0,3.25]}`: keep n·(x−point) ≥ 0 and cap.
- `{"op":"crop","min":[0,0,0],"max":[12,14,20]}`: intersect with a closed box.
- `{"op":"subtract","toolSha256":"…"}`, also union/intersect. Only one tool per job; pre-transform the tool in its own job.

The ordinary solid path scans and exact-welds Float32 coordinates (canonical
signed zero), requires a pair of oppositely wound faces at each edge, rejects
zero-area faces, checks Manifold status and positive total volume, then repeats
validation on the **serialized** STL. It cannot rule out every self-intersection,
inverted nested component, contact or thin wall. It does not test bed fit,
overhangs, clearance, supports, magnetic interfaces or actual printing. Even a
passing output is an unqualified derivative; retain the receipt, provenance and
recipe beside it and apply existing production gates separately. No editor
import limit has been lifted. A mesh reference is never used as a print master.

For transform-only review of an unclosed STL, deliberately opt into --reference
and a new **.reference.stl** file. This path reads 16,384 records per block,
transforms all facets, recalculates normals, drops facet attributes, scans the
output and sets topologyChecked=false. It can retain degenerates and lose
precision at STL rounding. It is not a fallback on strict failure.

The supervisor polls a disposable worker every 10 ms and publishes by atomic
no-clobber hard link only on success. Ctrl+C, --timeout and --max-rss-mib kill
the worker without publishing. The memory threshold is a **sampled guard**, not
a hard OS quota. For application integration use an OS job memory limit, local
file picker, trusted code, a private staging directory and an explicit source
license and hash policy. The CLI is not an untrusted server. Solid processing
still needs the entire indexed mesh in memory; most promising optimizations are
avoiding duplicate indexing by keeping an indexed master alongside its original
hash, and using the bounded transformation path for view-only tasks. No GPU
benchmark was run. Up to nine worker threads observed is not a measured speedup.

## Measured evidence, 2026-12-12

Linux x86-64 cloud guest, AMD EPYC 9V74 model string, nine visible CPUs, 9.7 GiB
RAM shared with other experiments, Python 3.12.16, pinned dependencies below.
Single trials under variable contention; wall time includes worker startup and
serialized readback, not outer interpreter launch or the benchmark harness.
Sampled worker RSS excludes parent, OS caches and temporary files on tmpfs;
short peaks can be missed. Reproduce from the scripts, not by comparing these
times directly to browser heap or assuming Windows performance.

| Source, case | Result | Worker seconds | Peak MiB |
|---|---:|---:|---:|
| Saint Hugh, 102,272, mirror/translate reference | 102,272 | 0.245 | 43.4 |
| Same, strict pose | edge rejection | 0.276 | 49.6 |
| CQIndustry steel frame, 195,732, reference | 195,732 | 0.320 | 43.8 |
| Same, strict pose | 195,732 | 1.043 | 103.3 |
| Same, cut / crop / largest | 125,174 / 93,574 / 21,724 | 0.853 / 0.636 / 0.471 | 115.7 / 104.7 / 122.8 |
| OpenForge circle floor, 211,640, upper cut | 211,640 | 1.035 | 150.2 |
| Same, left crop | 105,720 | 0.851 | 115.6 |
| Same, union / subtract / intersect | 211,656 / 211,656 / 12 | 0.980 / 1.139 / 0.596 | 149.6 / 146.8 / 106.0 |
| Terriv 251,428 / 1,013,804 / 2,127,948, scan | 6 / 12 / 149 zero-area faces | 0.207 / 0.522 / 0.902 | 40.5 / 40.5 / 40.6 |
| Terriv supply crate, 4,692,184, scan | 0 zero-area faces | 1.725 | 40.6 |
| Synthetic repeated 5M facets, reference | 5,000,000 | 4.890 | 43.9 |

The circle floor kept the face count after the Z cut but its volume fell
from 91,875.30 to 44,414.34 mm³. Union added 216 mm³, subtraction removed
144 mm³, and intersection returned 144 mm³. These checks matter more than
face count alone. Edge failures also occurred for CQIndustry's alternate
control platform and can tower stairs. No silent welding tolerance was added.
Multi-million solid CSG remains unproven. Tests cover malformed tables,
nonfinite values, open edges, transform parity, component extraction, cut,
crop, CSG, stale digests, no-clobber and abort/retry. See measurements.jsonl
for individual receipts; no source or derivative STL is committed.

External fixture provenance (matching by SHA-256 in the receipts):

- [Devon Jones / OpenForge](https://github.com/devonjones/OpenForge/tree/5156fc7403e630505c27dbd59115b0f11628115e/modules/rise_of_the_runelords/skull_crossing): magic_circle/circle_floor_1.stl, skull_crossing_model/wall_skull.stl.
- [medicationforall / CQIndustry](https://github.com/medicationforall/cqindustry/tree/c5830783dc7c8743d9d787698dc1a5bb0c7a79bc/stl): power_steel_frame, power_control_platform_alt, can_tower_stairs.
- [Lincoln 3D Scans / Oliver Laric](https://threedscans.com/lincoln/saint-hughs/): Saint Hugh.
- [Terriv](https://terriv.itch.io/tabletopstuff): wall4, corner1, corner4 and supplyCrate1 scan receipts only.
