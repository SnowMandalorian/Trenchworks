# Iron Colossus

Experimental display-diorama engineering, based on Iron Unity merge `de06de5bb9c47f42b84867224ea0cf5577eb20d9` ([#47](https://github.com/SnowMandalorian/Trenchworks/pull/47)). Nothing here replaces the production scanner, guided geometry, physical standards, validators, archive formats, or the Windows installer.

## Recommendation

1. Keep display and placement in the browser. Start with existing Field Studio instancing and disposable display proxies. Preserve the file identity and the full-resolution transform recipe. A missing source cannot be replaced by a preview.
2. Select a backend **per operation**. Prefer bounded affine processing for transforms. Compare a narrowly scoped local native worker with current in-browser WASM for full-resolution topology jobs. Require exact input receipts and tested limits; do not advertise general dense solid editing.
3. Use Blender as a separate, local art and troubleshooting tool for selected crops, extraction, rendering and explicit repair. Do not rely on Blender's STL import retaining every face, and do not auto-fallback to it when the solid kernel refuses a mesh.
4. Preserve authoring geometry. A lightweight proxy is an approximation, not a print master. Export each part with a new digest and validate it separately. For oversized scenes, favor a seam through a separately manufactured display foundation, away from existing detail.
5. Do not add game footprints, movements, or edition rules. Muse's measured dimensions, provenance, proxy and segmentation guidance informed these experiments; its backend choice was treated as a hypothesis.

## Prototype entry points

- [Browser](browser/README.md): isolated Manifold WASM worker and download verifier.
- [Native](native/README.md): Python CLI backed by native Manifold. Includes separate audit/streaming and solid modes.
- [Blender](blender/README.md): headless Blender runner with explicit operation and output receipts.
- [Fidelity](fidelity/README.md): compare real geometry at matched levels, distances in mm, topology and close-ups.
- [Proxy](proxy/README.md): browser composition, persistence, and full-count one-part bake or interoperable recipe.
- [Section](section/README.md): sectioning across an editable exhibition base or a chosen cut through a miniature.
- [Art compositions](art/README.md): three hash-locked Blender display studies, reproducible with the private originals.
- [Independent QA](qa/README.md): source-derived cut oracle, recovery, and unchanged print-gate evidence.
- [Contract and verifier](coordination/contract.md): source roles, affine conventions and independent cross-output test.

## Example: evidence from actual artist geometry

One 329,036-facet CQIndustry platform was opened in the browser using a 10,304-facet display proxy and exported from the original with all 329,036 facets. The browser's recorded matrix also ran in the native reference CLI. An independent all-facet comparison against the matrix reported a maximum axis error of 0.00000763 mm for each backend. STL bytes and hashes differ; the geometry/winding comparison passed. **That art piece did not pass the strict support check.**

Separately, the 211,640-facet OpenForge circular floor was placed on a 287 mm concave display foundation. Its seam was placed clear of the original artwork. Exported 123 mm and 164 mm sections independently passed the unmodified digital strict validator and a matched seam audit. This is not a slicer or physical print result.

## Windows reproduction order for Codex

1. Isolated checkout under `A:\Projects\`; keep the current app/profile/port untouched. Start from this draft head and record versions. Run the frozen install, production test suite, build and `node --import tsx scripts/iron-hashes.mts`; historical git objects are required by the hash script. Cloud baseline: 66 passed, two optional Siege Lines fixture skips, production build passed, four current guided shapes match the post-bevel checksums.
2. Open the existing Iron Unity dense viewer before the isolated proxy and browser tools. Use the same authorized locally held files and record SHA-256, bounds and triangle counts: St Hugh ~102k, Terriv wall ~251k, corners ~1.01M and ~2.13M, crate ~4.69M. The Terriv sources are read-only benchmarks unless the applicable adaptation terms are established. Treat synthetic or tiled repeats as different workload classes.
3. Use CQIndustry `power_steel_frame.stl` at Z ≥ 8.125 mm and OpenForge `circle_floor_1.stl` for matched solid cases. Compare extents, volume, boundary/winding diagnostics, maximum geometry error away from the cap, and float32 STL readback. Report input rejections and canceled jobs. Do not compare unlike memory scopes.
4. Run the proxy's Windows browser smoke and test missing or wrong source, negative determinant transform, cancellation/retry, a fresh profile and saved layout restore. Verify the native recipe on the exact same source with `coordination/verify_affine.py`. Keep transformed open-surface references and print candidates clearly separate.
5. Reproduce the two-part exhibition foundation in the isolated section tool. Validate the exact saved parts, then load the user-owned demonstration into Bambu Studio with the chosen nozzle to check supports, first-layer footprint and actual part envelope. Do not equate zero digital gap with a physical fit. Print a seam coupon before printing a full display.
6. Only after this pass, consider a local bounded desktop job runner for a defined crop/extract vertical slice. Avoid replacing the existing archive or production geometry layer. Keep artist originals and all derived geometry outside Git.

## Comparative evidence and limits

All rows were observed in the cloud Linux x86-64 workstation (AMD EPYC 9V74 class; nine visible CPUs; about 9.7 GiB exposed memory), not the owner's Windows PC. Browser: Chromium 143 and Manifold WASM 3.5.1. Native: Python 3.12.16 and Manifold 4.0.0. Blender: 4.5.17 LTS. These are experiment timings, not promises about interactive frame rate or peak machine memory.

| Test | Browser worker | Native CLI | Headless Blender |
|---|---|---|---|
| Inspect exact 4,692,184-facet crate | Full read plus indexing, ~4.08 s; ~407 MiB sampled worker memory. Placement path uses a different, bounded proxy. | Streaming read-only scan, ~1.73 s, ~41 MiB process RSS. It does not build the same index. | Larger read-only audit is a different path from normal STL import. Exact audit of 1,013,804-facet corner preserved count and surfaced degenerate records where normal import dropped 45 faces. |
| Same steel-frame plane Z ≥ 8.125 mm | 128,892 facets; 12,585.589858 mm³ after independent STL readback; ~1.28 s harness wall. | 123,158 facets; 12,585.589860 mm³; 0.727 s and 131.9 MiB sampled process tree in independent no-ground run. | 129,252 facets; 12,585.589147 mm³; 3.165 s and 504.6 MiB sampled process tree in independent no-ground run. |
| Matched OpenForge floor and box, 211,640-facet source | Solid union added 216 mm³; subtraction removed 144 mm³. | Same volume changes; tested serialized output. | Analytic controls passed; three Boolean jobs on a different real pair produced empty results and were refused. Not a comparable performance claim. |
| Multi-million experimentation | Positive cut on five repeated OpenForge floor copies (1,058,200 facets), 6.41 s worker wall; 5.5M synthetic streamed affine, not solid. | 5M synthetic streamed affine, 4.89 s with ~44 MiB peak; not solid. | No multi-million solid result to claim. |

The three cuts agree on volume within the reported precision but triangulate differently; none are claimed byte-identical. Those cases do not establish equivalence of release quality. For example, the real proxy-edit platform failed support checks; geometry preservation and print suitability are different criteria.

A fidelity sweep tested seven actual artist meshes, six method/ratio variants each, and matched cameras. On one 602,550-facet Gothic ruin, 50% Blender collapse retained all seven measured edge-connected islands and had ~0.055 mm worst **sampled** bidirectional surface distance; the 15% meshoptimizer candidate retained one of seven measured islands. Some of those islands are microscopic. On a different Celtic relief test, a 0.0019 mm 95th-percentile measure failed to reveal a 0.951 mm reverse-direction sampled error. No setting is qualified as a default print reduction at either nozzle size.

In the independent no-ground pair, native serialized the cap at exactly Z=8.125; Blender serialized its first cap vertices at Z=8.1250038147. Set a justified geometric comparison tolerance rather than using cross-kernel exact plane equality.

Independent Chromium 158 repeated the same ungrounded steel cut (128,892 facets, 12,585.589858 mm³; 1.069 s from Run to ready), rejected a mismatched source SHA and recovered after Escape cancellation. All three steel cuts still failed the strict 45° overhang gate, including the grounded variant. The OpenForge exhibition sections passed; deleting one face from either made it fail. The second exhibition section is a deliberately plain 36-facet foundation extension, not a second complex sculpture.

### Draft workstreams

| Workstream | Review branch |
|---|---|
| Native CLI | [#48](https://github.com/SnowMandalorian/Trenchworks/pull/48) |
| Sectioning | [#49](https://github.com/SnowMandalorian/Trenchworks/pull/49) |
| Blender | [#50](https://github.com/SnowMandalorian/Trenchworks/pull/50) |
| Composition | [#51](https://github.com/SnowMandalorian/Trenchworks/pull/51) |
| Fidelity | [#52](https://github.com/SnowMandalorian/Trenchworks/pull/52) |
| Browser geometry | [#53](https://github.com/SnowMandalorian/Trenchworks/pull/53) |
| Independent QA | [#54](https://github.com/SnowMandalorian/Trenchworks/pull/54) |
| Visual studies and recipes | [#55](https://github.com/SnowMandalorian/Trenchworks/pull/55) |

All lane drafts are code/evidence only. The owner has separate private placement, section, fidelity and art deliverables. None should be interpreted as a production deployment.

The independent source oracle integrated the clipped original triangles directly, without a generated cut, at 12,585.589859 mm³ retained volume and 199.250799 mm² cap area. This agrees with all three serialized outputs. The actual display foundation parts had opposing seam faces of about 383.400 mm² and a zero X gap; the independent serialized volume difference was about +0.001 mm³. Exact original read-only scans found 0, 6, 12, 149, and 0 zero-area faces across the five reference inputs in ascending size order. A clean byte layout is not a closed-solid test.

### Candidate decisions

| Lane | Decision for the next implementation |
|---|---|
| Browser geometry | Keep as a bounded research path; measure larger solids on Windows before exposing it generally. |
| Native geometry | Lead candidate for local repeatable solid jobs; require Windows setup, cancel/retry, disk and memory gates. |
| Blender | Keep as optional authoring and diagnosis, not a fallback that bypasses strict solid checks. |
| Detail preservation | Adopt two-way distances and matched close-ups as preview acceptance evidence. No default print decimation. |
| Proxy-based construction | Integrate source-linked grouping and recipe export first, with unqualified bakes visibly separate. |
| Sectioning | Validate a seam away from detail first; require the slicer and physical coupon before fit claims. |
| Artistic scenes | Keep as independent visual compositions with source-locked recipes. Do not imply complete scenes are ready to print. |
| QA | Retain independent source geometry oracle, actual serialized checks, intentional breakage controls and exact draft revisions. |
