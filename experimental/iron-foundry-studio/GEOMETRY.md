# Studio geometry: screened working copies

See [the terrain ADR, tests and integration record](TERRAIN.md) for the placement, repair, contact and Join paths.

This is an isolated Studio worker, not a change to ordinary Foundry import, dense preview, or the production print verifier. Use the complete STL buffers, never displayed triangles. Vite bundles the worker and Manifold WASM locally. Each operation has its own disposable worker, supports cancellation and times out after 120 seconds. Inputs are not detached, overwritten, repaired automatically, or simplified to fit.

## What each operation means

- **Cut** keeps the chosen side of a horizontal world-Z plane in millimeters. Above is the default. Its cap stays at the requested height.
- **Crop** keeps the slab from `z` through `maxZ`. A limit beyond the model does not cut that side. At least one plane must remove material.
- **Flatten** removes everything below `z`, caps the part, then translates that height to Z = 0. It does not crush or remesh the lower surface.
- **Join** requires actual positive intersection volume and a single connected result. Merely touching faces, edges, or corners are insufficient. The API also routes multi-part export through this checked union, not concatenation.
- **Repair a copy** (`mend`) operates in source space. Confirming replacement preserves the Table pose. Results are independently re-indexed and checked for crossings. The recipe records the changes.
- **Fix face winding** (`repair`) explicitly reorients an otherwise closed, connected, orientable shell. This narrower operation only reverses vertex order on triangles. It cannot fill holes, weld seams, remove duplicates, separate shells, or resolve intersections. It declines already outward, consistently wound models.
- **Export** of one part bakes its pose only. Positions are world XYZ, mm, Z up. Mirror local X before uniform scale, rotation around Z in degrees, and translation. The selected pose also applies to winding fixes.

## Limits and evidence

Studio screens at most 1,100,000 combined input facets, 1,100,000 result facets, and 32 inputs per job. Total input bytes are capped at 55,002,688. ASCII decoding uses Foundry's separate 24 MiB / 250,000-face per-source limits. There is no promise that every job at these ceilings fits a particular device. A large reference being viewable is not evidence it is editable.

Exact Float32 indexing checks paired, oppositely directed edges, one fan per vertex, one connected solid (enclosed cavities supported on Join and single export), nonzero triangles and positive signed volume. The worker compares the oriented triangle set before and after Manifold intake, restoring bounded off-seam retriangulation on Join. Single pose export avoids retriangulation. It re-reads the binary STL, checks topology again, compares the serialized triangles and kernel volume, and checks the extent and signed planar area of each requested cap. On cut, crop and flatten, every original triangle strictly inside all active retained half-spaces must reappear with the same oriented Float32 coordinates, allowing cyclic order and only the prescribed Z translation for flatten. A crop can have zero fully retained source faces.

Cut, crop and flatten retain the legacy small-mesh crossing screen and do not certify triangles on the cut. Explicit local repair, single export and Join use a full-resolution hierarchy and adaptive intersection checks. Join protects oriented triangles outside the other operands’ boxes. Physical fit, nozzle, support and print approval remain separate. The binary STL is a geometry-only working copy; normals are recalculated and STL attributes are not preserved. Keep the original.

## Reproduce from the repository root

```sh
node --import tsx --test experimental/iron-foundry-studio/tests/geometry.test.ts
```

For the optional high-memory synthetic grid add `STUDIO_DENSE_GRID=1` to the environment (PowerShell: `$env:STUDIO_DENSE_GRID='1'`). The connected grid has 1,098,144 input triangles. A 6 mm lower cut has 5,910 triangles and 51,060.375 mm³. Flattening the upper region yields 1,092,280 triangles, including 1,089,288 protected oriented source triangles. Both halves' volumes sum back to the source within 0.0001 mm³. This exercises a synthetic stress fixture, not a million-face artist asset or million-face union.
