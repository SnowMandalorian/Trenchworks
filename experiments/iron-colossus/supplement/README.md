# Cathedral of Ash: supplementary engineering handoff

This is the extension of the Iron Colossus research draft [#56](https://github.com/SnowMandalorian/Trenchworks/pull/56), not a rebuild of Iron Unity. Production and the installed app are untouched. All geometric outputs below are experimental. A digital validator does not replace slicing or physical fit tests.

## Crosswalk and priorities

The supplied package had measurements and triangle classifications, not the artist binaries or produced cuts. The earlier eight specialist lanes already implemented three engines, proxy placement, detail tests and off-art sectioning. This pass uses those instead of rerunning research or the previous cut. It adds one common matched three-way Boolean suite, an exact-ID shrine cut and positive repair, and a source-linked Cathedral fit/section study.

- **BA-272:** Exact supplied Smithsonian 150k source, matching SHA-256 `de75f3aa58ed3da3e27884cd96671ef172c98ce26f1b78510c4f3dda88e91e72`; [CC0 source mirror](https://commons.wikimedia.org/wiki/File:Cosmic-buddha-laser-scan-150k_(Smithsonian_Institution).stl). Scale 0.03 and translate Z to ground, 45.44 mm overall height. Design mm, not the original scan scale.
- **BA-274:** Exact Poly Haven [Boulder 01](https://polyhaven.com/a/boulder_01) glTF, bin, and all three texture SHA-256 values match. This is a 1:32 visual placement, not a terrain Boolean/repair trial.
- **BA-147 role substitute:** Existing [CQIndustry steel frame](https://github.com/medicationforall/cqindustry/blob/c5830783dc7c8743d9d787698dc1a5bb0c7a79bc/stl/power_steel_frame.stl), SHA-256 `544b594bb2a301407e6cfd22f2571a11a2156e11d82385620f6f50a7fc751c4f`. Used honestly as a stand-in for industrial kit work, never called BA-147.
- **Not recovered:** Exact BA-001 facade set, BA-268 wall, BA-101 trench kit, BA-147 panels, and BA-245 dense rubble were not used as exact binaries in this pass. Keep report envelopes and permissive visual stand-ins distinct from fit data. Do not infer a general 4M+ solid operation from smaller tests. BA-184 not a derivative target.

## Common job format

Retain existing v1 job format: explicit SHA identities, immutable orig/master, Z-up millimeters, positions not vertex IDs, and `{version:1, sourceSha256, operations:[...]}`. Each Boolean takes the same independently hashed operand; `intersect`, `union`, and `subtract` have their literal meanings. Positive-plane cut retains n·(x−p) ≥ 0. **The supplied draft spec stores column-major matrices; the working recipe is row-major.** Use the tested transposition in `make_cases.py`, never auto-detect layout. No automatic cross-engine repair/fallback; an explicit orientation repair is accepted only on the Blender repair lane. Do not migrate production scene schemas or storage on this evidence.

`python -B make_cases.py FRAME.stl SHRINE.stl NEW_PRIVATE_FOLDER` generates one identical short faceted box, matching JSON jobs, and a controlled fault whose one intentionally flipped face is neither a new raw artist file nor a natural defect. File identity is checked before any output. `python -B test_cases.py` covers affine convention, invalid/singular input, and one-record fault/restoration. Reuse the [browser lab](../browser/README.md), [native CLI](../native/README.md) and [Blender CLI](../blender/README.md), supplying the same job, identical source, and cap box (`--tool` native, `--operand` Blender). Isolated CLI output is never a print certificate.

## Results

| Geometry-producing case | Browser/WASM | Native | Blender |
|---|---|---|---|
| CQ frame union | 798,342.255952 mm³; 69,588 facets | 798,342.255953 mm³; 66,348 facets | Rejected one zero-area triangle |
| CQ frame subtraction | 8,592.255952 mm³; 69,552 facets | 8,592.255953 mm³; 66,632 facets | Rejected one zero-area triangle |
| CQ frame intersection | 12,585.589858 mm³; 128,892 facets | 12,585.589860 mm³; 123,162 facets | 12,585.589902 mm³; 129,260 facets |
| Exact BA-272 45.44 mm affine | Preserved all 150,000 facets | Preserved all 150,000 facets | Preserved all 150,000 facets |
| Exact BA-272 hem cut at Z=1.5 mm | 145,546 facets; 3,662.799696 mm³ | 145,546 facets; 3,662.799696 mm³ | 145,546 facets; 3,662.799453 mm³ |
| BA-272 one-face winding fault | No automatic repair | Strict transform refused | Strict transform refused; explicit orient restored the correct winding and reproduced the clean Blender output byte-for-byte |

Seven serialized shared Boolean outputs independently agreed on volumes, cap area and extents. Native and browser V(A)−V(A−B)−V(A∩B) residuals were about 1.14e−5 and 8.10e−6 mm³. They pass the explicit 0.0001 mm³ observed tolerance; do not silently claim the proposed 1e−6 absolute threshold. Outward edge pairs and volume are not licensing, self-intersection or support evidence. Union/intersection fail strict overhang checks. Both subtract files contain six closed islands; the unchanged single-solid gate rejects the combined file, but grounding and checking each island separately passes digitally. Blender's failed branches did not publish STLs.

Browser CQ runs finished in ~0.98–1.05 s click-to-ready; native process runs ~0.66–0.82 s; Blender startup+job ~2.48–3.40 s. Not identical measurements, no Windows performance inference. Browser BA-272 cut took ~1.41 s click→ready; Blender ~2.29 s including startup/staging. Native and browser serialized within 0.000001 mm³ on this cut. The native original/reference detail check sampled each direction 8,192 times and preserved 1,923.392446 mm² of surface above Z=2 mm with deviation below 1e−10 mm. This deliberately excludes the edited cap and does not certify print quality.

The clean grounded shrine has one lowest vertex, no bed-level triangles, and fails the unchanged strict overhang gate in all three exporters. Treat it as something to mount or print with an appropriate supported workflow only after local checks, not as a support-free STL.

## Windows acceptance order

1. Reproduce side-by-side in a clean isolated checkout under `A:\Projects\`, using the three existing backend setup guides and exact source hashes. Record pinned engines, scope of time/RSS, repeats, rejected cases, no hidden fallback.
2. Reproduce the common cap-box suite and actual BA-272 separately. Root compare and existing QA code measure actual serialized output, not only kernel status. Run exact production validators; reject a one-file multi-shell candidate rather than altering validators.
3. Get exact BA-001 and BA-268 bytes with verifiable applicable terms. Measure the actual low band before adapting feet; neither available facade nor wall stand-in fits the proposed seats. Do not make the reported envelopes print acceptance. For BA-245, test a measured low-risk full resolution crop on a workstation with a justified memory budget only after exact authorized files exist.
4. Start the section experiment with the 180 × 240 mm halves and shrine socket test, not the full assembled scene. Use a slicer profile for the actual printer, check assembly clearance and print the coupon before a full display. No Windows, slicer, or hardware result here.

## Cathedral of Ash fit and section specimen

[Rebuild guide and fit evidence](art-fit/README.md). Actual imported artist geometry includes the exact shrine (150,000 faces) and the exact boulder (66,122 faces), plus two clearly labeled architectural stand-ins. The neutral blocks in the render illustrate the common datum; they are **not** the two engineering STL plates. This is one measured architectural fit view, not a finished miniature with trench, rubble crop, or four-angle acceptance.

The 360 × 240 mm generated display foundation splits at x = 180 mm into two 180 × 240 mm sections. The original strict validator passed both serialized pieces. Measured cap area is 943.62 mm² on each side; seam gap is effectively zero digitally. For the exact shrine's lowest 1.6 mm the verified XY envelope is 13.24574 × 8.22787 mm, giving 0.20 mm per side in the digital seat; the architecture stand-ins **failed** despite one dimension being matched. Do not fabricate the stand-in seats as proven fits. The private packet supplies the STL halves, separate key and coupons, not a finished assembly.

[Independent Boolean/affine evidence](../qa/ASH.md) and [detailed cut-preservation method](../fidelity/EDIT_BAND.md). The exact edited shrine also failed the unchanged support-free overhang check after re-grounding in all three backends. Blender retained detail outside the cut to within 0.000004 mm sampled worst error under the double-precision comparison; the earlier float BVH can overstate errors on very skinny near-coplanar triangles. These are measured digital results, never physical clearance or print claims.
