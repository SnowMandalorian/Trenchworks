# Dense display proxies

A dense mesh used to show a random subset of facets, leaving holes in the
Table, raycast targets and Shelf thumbnail. The import worker now builds a
bounded proxy for **display only**. It replays validated STL bytes, groups
equal or nearby vertices on a nested lattice, combines the incident planes
at each representative and clamps each result to its local source envelope.
Global extrema are pinned where possible. Shared edges therefore move together.
The worker coarsens and remaps in place as either its face or vertex list fills.
No additional full-size vertex/index copy and no new runtime dependencies.
Extra fixed work arrays total 18,808,576 bytes, plus the output (at most
4,320,000 bytes). Imports up to 120,000 triangles display every original face.

Thin details can vanish, nearby shells may touch visually, and proxies are
not necessarily watertight. If the input collapses to fewer than four faces
or the plane fit fails, the original seeded preview sample is used. **Never**
use a proxy for cutting, solid operations, export, measuring or verification.
Exact source bytes, SHA-256, original bounds, counts, and worker cancellation
are preserved. Existing stored previews need explicit reimport to regenerate;
the thumbnail cache distinguishes new preview buffers for the same source.

## Reproduce from the repository root

    node --import tsx --test experimental/iron-foundry-studio/tests/*.test.ts
    node --import tsx experimental/iron-foundry-studio/tests/denseProxyBenchmark.ts examples/iron-foundry/foundry-strict.stl 12

Use subdivision 1 for a local binary STL as-is. An optional third argument,
an empty local directory, saves 384 × 216 raw RGBA renders (reference, old
sample, candidate) and the subdivided STL if generated. Keep private inputs
and outputs out of Git. The harness reports total process peak RSS including
fixture generation/reference rasterization, **not** incremental worker memory.

Cloud Linux, Node 24: the above synthetic stress run subdivided a 19,872-face
repository fixture to 2,861,568 faces (143,078,484 bytes) without adding
sculptural detail. Import, hash and proxy took 2.09 s in one run. The 74,854
face display proxy covered the reference Shelf silhouette at 99.72% IoU vs
9.43% for the old sample. IoU measures overlapping opaque pixels divided by
their union in this one view; it does not measure geometric accuracy.
The built app also passed cancel during proxy generation, retry, placement,
move, save and reload in headless Chromium with SwiftShader. These are not
Windows performance, real artist-mesh fidelity, printing or Boolean claims.
