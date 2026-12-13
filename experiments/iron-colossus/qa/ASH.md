# Cathedral of Ash | independent artifact audit

**Seven of nine matched Boolean jobs released geometrically consistent working copies. None passes the single-piece support-free print gate.** This supplements the plane comparison; the browser run here is Chromium 143, not the earlier 158. See [readback metrics](observations/ash.json) and [unchanged validator results](observations/gates-ash.jsonl). No models included.

## What the supplied evidence can support

Read packages 02–04 and recomputed totals from benchmark CSV (SHA-256 `03d347059b41b3180a0faee25cd64c38ee2dc2b65acb72db7a30e9fad7024ce3`) without running the supplied program. 54 rows: 16 ancillary ZIP entries and 38 distinct mesh-entry hashes (37 binary STL, one glTF descriptor), eight IDs, 13,571,166 triangles. Left/right/crossing counts reconcile on every mesh; 44,329 faces crossed or touched each model's own midpoint plane in aggregate. Eight large meshes comprising 12,665,370 triangles had **no component counts**. File hashes do not prove eight complete kits; a glTF descriptor hash alone cannot attest to its binary buffers. The prior peak is process-wide. Those classifications generated no cut surfaces. Package 03 proposes a workflow; 04 explicitly describes an unbuilt composition. Neither establishes printability or speed on Windows.

## Same Boolean, same bytes, independent expectation

The current industrial test is a **substitute for BA-147**, not an ironcheese asset: [medicationforall CQIndustry power_steel_frame](https://github.com/medicationforall/cqindustry/blob/c5830783dc7c8743d9d787698dc1a5bb0c7a79bc/stl/power_steel_frame.stl), pinned in compare.py. Tool SHA-256 `c00c545089a4e1044a6340dfcb79847aaa1a517c87af10079eae23b857f7dde7`, AABB (-90,-50,8.125) to (90,50,52), mm. Only the lower box face crosses the artwork. These are actual two-operand CSG jobs, not three plane classifications. This deliberately constrained configuration enables a reference integral independent of any geometry kernel. It is **not** a general Boolean stress test.

Let A be the original frame and B the box. Integrate the retained fraction of each A facet around an apex on the crossing plane to obtain I. Derive D = V(A) − I, U = V(B) + D. The signed cap of D is the reverse of I; the cap of U is that of D minus 18,000 mm². Check serialized candidates against these expectations, including opposite pairs per exact edge, finite values and absence of degenerates.

| Operation | Expected mm³ | Native facets | Browser facets | Blender facets |
|---|---:|---:|---:|---:|
| Union | 798342.25594246 |66348|69588|refused|
| A minus B | 8592.25594246 |66632|69552|refused|
| Intersection |12585.58985923|123162|128892|129260|

Each released file agrees to 0.0001 mm³ and 0.0001 mm² absolute. This is **not** exact equality. The package's illustrative cube/sphere criterion, if interpreted as 0.000001 mm³ absolute on this different serialized fixture, fails: V(A) − D − I = −0.00001138 native, −0.00000810 browser. Blender diagnostics report one zero-area triangle for each refusal; no STL existed in either result slot. Good internal volume alone would have missed both failures.

Union and intersection fail the production 45° check even translated to bed. Subtraction instead produces **six disconnected posts**, not one. Repartitioning by full shared edges in memory, without repair, preserves every facet and gives six 10 × 5 × 43.125 mm pieces on each engine. **All 12 component checks passed** the unchanged one-shell validator. These are two representations of the same six placements, not 12 designs. Offer separation, not a suppressed warning. This is not slicer or physical evidence.

## Exact BA-272 control

The [Smithsonian](https://3d.si.edu/collections/openaccesshighlights) Cosmic Buddha representative is verified against the CSV and SHA in ash.py. The same 0.03 uniform scale and +22.720631103515625 Z translation preserve all 75,002 unique vertices bijectively and every one of 150,000 oriented triangles in native solid, browser affine and Blender files. The face test canonicalizes cyclic rotations, not reversals: deliberately reversing one face fails. Max vertex distances to the target are 0.0000018971 mm native/browser and 0.0000037194 mm Blender. Each has only one lowest vertex, zero bed area and a 45° violation. **Accept placement; defer print.** Do not reinterpret the owner's chosen display scaling as source metrology.

## Repeat without invoking supplied third-party scripts

From the combined checkout with the QA dependencies and SciPy (tested 1.17.0), Node + tsx. S is a private directory containing the incoming CSV at source/benchmarks/benchmark_results.csv, common v1 jobs and cap-box.stl under common/, ba/cosmic-buddha.stl, native OP.stl + OP.json, browser OP.stl + report.jsonl, blender OP/trial.json + candidate/{candidate.stl,receipt.json} when successful. OP is union, subtract or intersect. Shrine files: native/ba272-solid.stl, browser/ba272-shrine.stl, blender/ba272-shrine-transform/candidate/candidate.stl. STEEL is the external original. Use the lane guides to create these outputs first; both commands below **only read**.

```sh
Q=experiments/iron-colossus/qa
python "$Q/ash.py" "$S" "$STEEL"
node --import tsx "$Q/ashGates.mts" "$S"
```

This is a captured-case regression, expecting the documented Blender failures; re-evaluate both scripts if that engine starts releasing the two new files. No self-intersection proof, cross-architecture timing comparison, automatic license decision or production changes.
