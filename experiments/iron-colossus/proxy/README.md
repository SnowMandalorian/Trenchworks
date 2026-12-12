# Placement lab · Iron Colossus

Isolated experiment, **not** a desktop update. Open binary STL files as linked
full-resolution masters, place approximate instances, save a small JSON layout,
then re-read one original at a time for an **unqualified** STL or backend recipe.
No CSG, automatic grounding after a world transform, validation override, or
proxy-to-print fallback. No network service, private mesh or catalogue bundled.

## Run in a separate checkout

From the repository root, with the existing Node and pnpm toolchain:

```powershell
pnpm install --frozen-lockfile
$lab = 'experiments/iron-colossus/proxy'
pnpm exec tsc -p "$lab/tsconfig.json"
node --import tsx --test "$lab/proxy.test.ts"
pnpm exec vite build --config "$lab/lab.config.ts"
pnpm exec vite preview --config "$lab/lab.config.ts"
```

Open http://127.0.0.1:4817/experiments/iron-colossus/proxy/ in Chromium.
No changes to the normal app entry points. Use the isolated build above:
a cold default Vite dev server can reload during initial worker optimization.
For a quick control use `examples/iron-foundry/foundry-strict.stl`.

1. **Open original STL** or drop a source in the viewport. A repeated input adds
   another placement of that identity. The same file is scanned again, not
   retained twice. Do not supply a reduced child or overwrite your source.
2. Drag to move on the grid. Set X, Y, Z, yaw and positive uniform scale then
   **Apply**. Mirror X is in local space. Duplicate adds 35 mm to X, not a
   collision-free packing suggestion. Shift-click or select all, then **Group**.
   Grouping binds selection and movement, not geometry. Rotate about mean XY.
   Drag feedback on a freshly picked group member may show its own movement
   until release; the committed translation applies to every member.
3. **Save layout**. Preserve every original and its attribution separately.
   On reload, open each original once, then load the JSON file. Missing
   SHA-256 sources block restore rather than loading approximations. The JSON
   is a sidecar, **not** an .iron or portable .field archive. Closing discards
   selected files and unsaved placements. Removed placements do not discard a
   source until page reload.
4. Ungroup, select one object, then **Save native recipe** or **Bake one STL**.
   The latter produces one separate working mesh at its world coordinates.
   **Save last bake receipt** records output digest, recipe, bounds and count.
   Movement can place a part below or above the bed. Always revalidate in an
   appropriate full-resolution pipeline and inspect support requirements.
   Keep generated files private and respect each source's actual terms.

## Design and contract

Reuse Unity's `scan` via Field Studio's worker client, Field Studio's
`iron-field/1` layout validation, `rotate`, `checkBudget` and instantiated
`Stage`. The experimental `colossus-layout/1` JSON nests Field layout data with
per-item `mirrorX` and optional flat `group` IDs. Assets are `sha256-<digest>`.
Measured source bounds, not preview bounds, define the XY midpoint / minimum Z
pivot. The renderer alone maps (x,y,z) to (x,z,−y); each reflection has its own
centered proxy with reversed winding. Copies reuse its buffers. Flat groups
expand to individual poses, so all recipes stay backend-independent.

The **original** is the selected immutable File; in this transform-only subset
the **full-resolution master** aliases those exact bytes. **Display** is
disposable, **layout** records placement intent, and **output** is a separately
hashed full-count derivative. Nothing certifies a user-selected file was never
simplified *before* intake. Keep provenance and the authoritative source hash.
The bake worker will not accept a preview object, a swapped Blob, or a forged
pivot. It rechecks SHA-256, source bounds, binary table size, finite records and
nonzero output areas. It recomputes normals after Float32 placement, reverses
mirrored winding and clears proprietary STL attribute words. Source bytes are
never modified. It cannot detect self-intersection, manifoldness, orientation
errors in the input or physical suitability.

Recipe v1: `{version:1,sourceSha256,operations:[{op:"transform",matrix}]}`
with lowercase digest, 16 row-major values, column vectors, mm Z up. Matrix is
`T(x,y,z) Rz(yaw°) S(±scale,scale,scale) T(-pivot)`. Use e.g. the native lane's
`python native.py SOURCE.stl transform.json OUT.stl` from its own environment.
Its solid checks can correctly reject a reference that was merely transformed
here. No executable path, remote URL, or user-supplied formula is evaluated.

Existing scan limits carry over: binary STL, 256 MiB, 5M faces, 100k proxy
faces. Existing Field limits apply: 2,048 placements, 8M displayed triangles,
96 MiB cached preview arrays, 2 MiB layout intake. The budget includes both
mirror variants, **not** total browser memory. The board is a visual reference,
not a physical boundary. Bake reads 16,384 records at a time but output Blob
storage is proportional to one part. One disposable worker per operation;
Cancel terminates it without publishing an unfinished result. Keep extra disk
and memory headroom. Typed-array previews are not printable solids.

## Test route and observed results

Run the preview above, then in a separate shell with Python 3.11+, Playwright
and Chromium available (set CHROMIUM to the executable if necessary):

```powershell
$lab = 'experiments/iron-colossus/proxy'
py -3.12 "$lab/smoke.py"
$env:BED_TEST='1'
py -3.12 "$lab/smoke.py" examples/iron-foundry/foundry-strict.stl "$env:TEMP/colossus-control"
```

Each explicit output directory must be new, outside Git. Default exercise:
2 placements, save group, rotate, reload, attempt missing-source restore,
relink, reapply layout, ungroup, transform and inspect full-detail coordinates,
winding, file sizes and SHA-256. BED_TEST uses a single 1:1 yaw-90° mirrored
placement at (0,0,0), rather than the deliberately translated/scaled stress
pose. For a **slow dense** source use REFERENCE_ONLY=1; it cancels, retries,
captures the UI, and exercises five selection/duplication cycles and a final
group rotation without exporting a derivative. Timing includes automation.
Unset those variables for ordinary smoke tests.

One cloud Linux Chromium 143 software-renderer run per case, not owner-PC
performance, hardware throughput or a frame-rate measurement:

| Source | Original → proxy → output facets | Verified status / bake + download |
|---|---:|---:|
| [CQIndustry platform](https://github.com/medicationforall/cqindustry/blob/c5830783dc7c8743d9d787698dc1a5bb0c7a79bc/stl/power_control_platform_alt.stl), medicationforall | 329,036 → 10,304 → 329,036 | 1.31 / 0.90 s |
| [Celtic corner](https://github.com/devonjones/openforge-cut_stone-internal/blob/a6e68152b32163bbce123df94c53f5b4fc98c14b/accessories/celtic_knot_floor/cut_stone_floor.2x2.celtic_knot.corner.b.stl), Devon Jones | 78,568 → 13,446 → 78,568 | 1.50 / 0.86 s |
| [Crate](https://terriv.itch.io/tabletopstuff), terriv | 4,692,184 → 27,290 → **not baked** | 6.31 / — |
| Repository strict control | 19,872 → 13,393 → 19,872 | 0.75 / 0.23 s |

Crate cancel/retry passed, then 32 linked placements and rotation took 5.40 s
including browser button actions and two animation frames. No assertion of
physical detail survives a proxy reduction. Source and output digests and
measurements are in results.json. On independently applying the unchanged
production verifyStl to the three BED_TEST downloads, the platform and Celtic
corner failed the 45° gate. The control passed. The control is not evidence
that either foreign mesh qualifies. No physical, slicer or Windows checks.
