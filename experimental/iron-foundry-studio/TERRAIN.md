# Studio terrain alignment and solid checks

Isolated Studio change for [#65](https://github.com/SnowMandalorian/Trenchworks/issues/65), based on 62368f8 (descendant of [#67](https://github.com/SnowMandalorian/Trenchworks/pull/67)). No production entry, installed build, printer profile or package change. All measurements use mm, Z up.

## Build a scene

1. Import the original STLs. Place each on the Table. Pick the one to move. Wait for “Reading the original edges” to finish.
2. Drag near an opening. A turquoise line and a release hint show the proposed seam. Release to snap. Hold Alt for free placement at the current height, or disable drag assistance. Escape cancels. The 10 mm grid and number fields still work.
3. To pick a different route, choose the neighbor in **Match with**, then **Find a fit**. Use **Next fit** to cycle the proposed openings and turns. Review the floor, any difference in base heights, widths and remaining gap. **Snap** accepts the preview. **Check contact** examines the selected pair at the current saved placement. A warning means the engine could not establish clearance or found a conflict.
4. For a straight wall choose **Preview touch**. If the app offers **Find a fit**, try it first. For other seams, line up the parts using the arrows or exact positions. Select the direction **the moving piece should travel**. For example, choose **Down** to rest a wall on a floor. **Preview slide** keeps your turn and both other coordinates. Inspect the turquoise contact marker and the proposed change. **First contact only** may mean a rock stops the move before the edges meet. Cancel, adjust sideways or turn, and retry. A slide never promises matching floor heights.
5. **Group** links the chosen pieces and their groups. Drag, nudge, turn about a selected member or duplicate together. **Ungroup** restores individual controls. Project saves and Undo retain the links. No source is rewritten or fused.
6. For fusion, ungroup. If source surfaces cross, select each source, choose **Repair a copy**, **Preview edit**, inspect the report, then **Replace on Table**. Downloaded repair copies use original size and coordinates. A replacement keeps its Table pose. Originals stay on the Shelf. Undo restores the former placements.
7. Select **Join two pieces** and choose the other piece. A flush seam alone has no overlap volume. For fitted openings you can explicitly choose a 0.20 mm overlap on the new copy. Otherwise set the desired overlap manually. Check the preview before replacing or downloading. An oversized working copy needs splitting or resizing before printing. Shrinking a terrain set changes its scale and hardware fit.

## Workshop assembly decision and field results

The starting revision was Workshop 46a29ad including #68–70. The original port matcher models trench openings. Its separate wall path looks for exact exterior planes, keeps 24 large triangles on each plane and needs a single overlapping triangle pair above a size threshold. This missed broad contacts divided into small facets. Above 300,000 triangles the wall descriptor was absent. The topology check also excluded some otherwise useful surfaces. The same refusal appeared for unrelated causes.

Keep the fast proofs and the existing trench choices. When there are no ports and one plausible axis within 3 mm, **Find a fit** can now measure contact across the whole source. Automation requires positive face contact. A deliberate axis slide works even with a recessed edge or imperfect topology. This gives the user control over direction, turn and offset without having to select a tiny triangle from a display proxy. It cannot infer the artist's intended connection from physical contact alone.

The worker verifies source digests and transforms original vertices in double precision. A BVH limits the triangle pairs considered. Over each common projection the relative depth is affine. Test enclosed vertices, edge intersections and collapsed projections using adaptive 2D orientation signs. Take the first contact from outside, stop 0.00000001 mm short on a sloping witness and recheck the proposed pose within 0.0000001 mm. A negative travel distance can mean the wrong direction or an existing overlap. It does not establish volume. **Check contact** tries directional separation before the existing crossing and volume checks. This avoids false crossings caused by rounding world coordinates back to Float32 after a reload.

The checked slide considers the whole path. Strictly separated neighbors can be excluded cheaply. Remaining neighbors need directional ordering or a transverse separating plane that holds throughout the slide. Recheck actual side contact when sliding along a support. Ambiguous paths are refused. Existing automatic trench placements check the destination and can rotate or jump between openings. Free dragging, numeric edits and grid movements remain manual. A pair check says nothing about unrelated pairs on the table.

Worker limits are 60 seconds, 1.1 million binary facets per original, 3 million total loaded facets per slide, 24 possible neighbors and 8 million triangle pairs per traversal. ASCII decoding has separate limits. Cancellation terminates the worker and invalidates the pending response. Only acceptance uses the existing pose history. No schema change or new runtime dependency.

### Private Windows qualification

The file list and three holdouts were fixed before tuning. Use private copies only. The Windows x64 package ran with a test-only profile redirect in its extracted shell. Rendering, storage, workers and controls came from the built application. No runtime or customer data ships in this change. Values below are digital observations. Areas use an independent planar union/intersection of the original support triangles. FCL distance probes on each side of the proposed contact checked approach along the selected axis.

| Case | Workshop baseline | Result |
| --- | --- | --- |
| Lookout and Dugout | Four choices | Same 3 mm floors, preserved undo and reopen |
| Two wood floor sizes | No route | Automatic 1 mm slide, 187.45 mm² common patch |
| Decorated corridor and metal floor | No route | 16 mm² end contact. Downward seating also checked at 84 mm² |
| Repeated corridor and patterned stone corner/cross | Immediate move | Preview and cancellation before commit, 500 and 74.90 mm² respectively |
| Plain and niche walls, 760,794 triangles | No route | Automatic declines. Manual slide travels 1.11347 mm from a 1 mm box gap. First contact only |
| Long section and endcap | Initial offset already past contact | Move apart, then slide 1.99998 mm. Local touch only. No floor guarantee |
| Long section and unrelated lookout | No route | Still no matching opening. Explicit slide cannot assert trench compatibility |
| Reserved junction and traverse | Six choices | Cycle, cancel and snap at 3 mm floor, 3409.59 mm² |
| Reserved corrugated and recessed walls | No route | Manual first contact after 1.11422 mm |
| Reserved timber and skull walls | No route | Manual first contact after 1.00200 mm. No claim of a flush joint |

A connected seven-piece hall had eight shared patches, two additional edge contacts and eleven separated pairs in an independent 21-pair check. A separate eight-piece scene contained 1,739,674 placed triangles. Both survived a full process exit. The dense scene was also recovered by opening a named version from an empty table. A third object blocked travel between clear endpoints. A 1 mm wood overlap was diagnosed by a crossing check. The 18 source hashes and corresponding stored originals matched. No physical fit, user trial or print qualification is implied.

For an optional cold solver benchmark put copies named Planks, Boards, Corridor, Metal, Plain and Niches with .stl extensions in a private folder. These correspond to the two wood floors, decorated wall, metal floor and two dense trench walls above. Set ASSEMBLY_DIR to that folder and run `pnpm exec tsx experimental/iron-foundry-studio/tests/slide.bench.ts` at the repository root. This checks source digests, displacement and immutability. It reports solver time and cumulative process peak RSS. For native measurements, load the first two pairs and two copies of the dense pair on separate rows. Time preview click through result, sample the process tree and record a 16 ms renderer timer. On this Windows machine the wood preview took 222 ms, the downward slide 243 ms and the two dense slides 1.36–3.49 s. During the longer slide the maximum timer interval was 39.7 ms. Cancel returned in 25 ms. Peak summed working set was 736 MiB including shared pages. The final repeat measured 241 ms and 235 ms for the two smaller moves, 1.35–1.86 s for dense slides, a 22 ms maximum timer interval, 25 ms cancellation and 720 MiB peak summed working set. Results vary with load.

Eva can review this against Workshop without a save migration. Muse can review the distinction between surface and first contact, the direction labels and marker visibility. No release or main merge is part of this change.

## Original investigation and acceptance record

| Stage | Finding | State |
| --- | --- | --- |
| Baseline | On the ordinary source path, the first operand failed oriented-face comparison during Manifold intake before union in either order. Moving the other model cannot fix it. The older crossing screen stopped above 600 faces. | Reproduced |
| Placement | Grid rounding acts on the origin. The separate support ray only finds a resting Z. Neither establishes opening correspondence. A 139,12,0 placement overlaps the first terrain. The new full-source check detects crossing surfaces. | Reproduced in Studio |
| Alignment | Two openings each, four pairings. Lookout at origin, Dugout at +150,0,0. The +X and −X faces coincide at X=75. All triangles lie in opposite closed half-spaces. The openings run from −21.5 to +21.5 and both seam floors are Z=3. The originals retain their digests. | Drag, cycle, contact, grouping, recovery verified |
| Repair | Both sources are closed but have 283 and 11 intersecting face pairs independently found by CGAL. Local corrections retain all 111,298 and 96,136 triangles. Maximum vertex movements 0.149901 and 0.000500. Respectively 110,741 and 96,126 faces keep every corner unchanged. | Reopened with zero pairs. Both individual repairs sliced on stock A1 0.4 nozzle, 0.20 layers, empty warning fields |
| Join | With explicit overlap, second origin at +149.8. Deterministic operand order, four protected triangles restored. 209,072 output triangles, one outward boundary, two enclosed inward cavities. Independent parity and CGAL checks, zero crossings. All 109,995 + 94,773 oriented source faces strictly outside the other operand’s box retained exactly in posed Float32. | Saved and reopened in the Windows Chromium renderer. Ordinary export refuses 299.8 × 150 × 59.21 on the 256 mm plate |
| Integration | Eva owns the consolidated release. Reconcile the panel with newer Studio controls, verify Windows package, Save As, reopened file and owner trial before any release decision. Muse should review the seam cue, cycling, recovery and artistic changes. | Awaiting review, no merge or installation |

A failed reverse-order experiment produced crossings in the serialized seam. The application refused it. Sorting the Boolean operands alone still gave different record ordering because Manifold assigns IDs at construction. Sorting before construction stabilized both calls. The private test pins the resulting digest and repeats both orders. This is an observed result for one pairing and pose.

## ADR · separate alignment from solid operations

**Decision.** Use immutable sources and two different worker paths. Rendering may use a proxy. Placement analysis reads the verified original once per resident content hash when a pair is present and selected. It streams binary records through a replayable iterator and caches only small geometric descriptors. The worker queue runs one analysis at a time, drops removed sources and terminates after 60 seconds. Manual pair checks use disposable workers. Solid jobs still verify source hashes, honor cancellation and revision invalidation and retain the 120 second deadline. Results are separate children with parent hashes, poses and change details in the recipe.

**Functional geometry.** Group nearly vertical triangles by angle and offset, weighted by area. Re-evaluate dominant planes against every source vertex. For each possible boundary, intersect triangle edges at 256 transverse stations. Identify continuous low regions bounded by shoulders, estimate the floor with a median and refine the two jambs by a horizontal triangle section. Compare reversed profiles, width, rise, motion cost and rotation. Oppose the normals, match opening centers and floors, then allow enough separation for projecting detail. Reject gaps above 0.12 mm. Automatic capture requires proximity within 9 mm, turn below 18°, base and gap discrepancies below 0.001 mm and width discrepancy below 0.05 mm. Larger plausible adjustments need preview and confirmation. Check all other placements conservatively. A third uncertain piece can veto a valid fit. More than 16 nearby targets require choosing the neighbor.

**Contact and topology.** A separating support plane proves absence of bulk interpenetration at an aligned seam even for broken shells. The cached fit is a seam estimate. For arbitrary poses, **Check contact** builds triangle bounding-volume hierarchies, uses [adaptive orientation predicates](https://github.com/mourner/robust-predicates) and distinguishes coplanar contact from transverse crossings. An axis gap is a lower bound. If containment remains possible, check screened solids for common volume or report uncertainty. Position tolerance scales with model extent. Intersection predicates use signs rather than welding within a tolerance. Exact indexing checks paired oriented edges, vertex fans and signed volume. Surface intersection tests exclude the shared simplex. A separate full scan checks serialized repair and union outputs. Multiple boundary shells require a single outward shell and negative inner shells with solid-angle containment and no nesting inside each other.

**Repair.** Remove only exact duplicate and zero-area records on explicit request, propagate orientation, then search displacement directions on crossing vertices, preferring small improvements. Use local one-ring relaxation when individual moves stall. Preserve connectivity, cap movement at 0.15 mm in source coordinates and reject changes above 0.1% of oriented volume. The final exact re-index, topology, crossings and oriented face comparison must pass. Open seams, disconnected solids, ambiguous internal faces and non-manifold incidence can block repair. Near-coincident distinct points are left separate. There is no automatic hole filling, voxel reconstruction, decimation or removal of islands. A geometric bound cannot guarantee subjective detail quality.

**Union.** Require positive intersection volume, consistent volume accounting and a valid output. Preserve the exact source away from the other operand's bounds. A bounded restoration replaces altered triangle patches only when the matching source vertices exist and the patch counts agree. Validate the resulting serialized mesh again. This protects oriented geometry outside that box, not all triangles inside a broad overlap box or original STL normals and attributes. No independent formal proof of every possible Boolean seam is claimed.

### Alternatives considered

| Approach | Reason for the decision |
| --- | --- |
| [Manifold](https://github.com/elalish/manifold) | Apache-2.0, already shipped locally as 3.5.1 WASM. Fast connected solid Boolean operations. Topological manifoldness alone did not preserve source diagonals or prove embedding in our experiments. Keep independent checks. |
| [CGAL polygon processing](https://doc.cgal.org/6.1/Polygon_mesh_processing/index.html) | Strong separate intersection oracle. Use in external QA. A native exact construction pipeline would require bounded process memory, packaging and review of [package-specific licensing](https://www.cgal.org/license.html). No CGAL runtime in Studio. |
| [Open3D](https://github.com/isl-org/Open3D) | MIT. Useful mesh diagnostics, but another native deployment and mesh copies alongside the existing runtime. No demonstrated advantage for this seam. |
| [libigl](https://github.com/libigl/libigl) | Rich winding and arrangement tools. Review MPL core and GPL/CGAL dependencies per module. Native integration and intermediate arrangement costs require a separate qualification. |
| [Blender Boolean](https://docs.blender.org/manual/en/latest/modeling/modifiers/generate/booleans.html) | Exact solver worth retaining as a lab comparator. GPL host distribution, startup and process containment add release work. No automatic remeshing of sculpt detail. |
| [robust-predicates](https://github.com/mourner/robust-predicates) | Unlicense. Small direct dependency for adaptive 2D and 3D signs, bundled in workers. No geometry service or alternate runtime. |

These comparisons are engineering choices for this desktop architecture. Only Manifold and the independent CGAL checks were measured here.

## Scope and recovery

- Upright, predominantly planar open ends. The trench may turn between ends. Fully curved mating faces, roofed tunnels, deep undercuts, fragments, small details, disconnected patches on a common plane and strong projected lips can defeat recognition. A cross-section cannot prove walkability through the tile. Cycle the detected fits or use manual placement. No arbitrary point-picking tool.
- Binary geometry analysis is bounded by the existing import allowance. Manual pair checks and ordinary jobs share the combined 1.1M-facet limit. Self-intersection repair refuses more than 1,000 pairs, exhausted local work budgets and unresolved folds. Worker timeouts discard the job. Dense cut and crop keep their separate Tray rules.
- All geometry is in mm. Very large coordinates, non-cardinal rotations and rescaling can create new Float32 degeneracies. Repair before placement when possible. Try other poses if a seam fails or use Group. Individual printability, hardware clearance, physical fit, supports and artistic approval remain external checks.
- Group metadata is optional in v1 saves. A previous build that rewrites a layout can drop the links. Keep scene versions separate during integration.

## Reproduction

Use the frozen install and build instructions in README. From this Studio directory, set TERRAIN_DIR to the private four-tile STL folder, REPORT_DIR to a private evidence directory outside Git and CHROMIUM_PATH to the test browser. Omit TERRAIN_DIR for public tests. Use a fresh report directory. No assets, screenshots or exports belong in Git.

```sh
node --import tsx --test tests/*.test.ts
node --import tsx tests/terrainBenchmark.ts
python tests/terrain_workflow.py
python tests/independent_audit.py
```

Set STUDIO_DENSE_GRID=1 for the large synthetic control. QA used Python 3.12, playwright 1.66.0, psutil 7.2.2, numpy 2.4.1, scipy 1.18.1 and cgal 6.0.1.post202410241521 in an isolated environment. The audit reconstructs exact indexed OFF, checks CGAL intersections, computes shell volumes and independent parity, and compares cyclically ordered protected triangles. Run the repository’s scripts/iron-slice.py on each repaired file separately with installed Bambu Studio for the optional local slice. Never send a printer job during QA.

## Measurements and regression status · 14 December 2026

Windows, Node 22.24, pnpm 12.29, bundled Manifold 3.5.1. One local benchmark run. Full STL analysis took 128 / 165 / 140 / 144 ms for Traverse, Lookout, Junction and Dugout, finding 2 / 2 / 3 / 2 openings. The Node process peaked at 139.3 MiB RSS. The following times cover cached proximity, ranking and neighboring-piece checks over 1,000 samples after 50 warmups. The fixture repeats those four meshes at 160 mm intervals.

| Placements | Median ms | p95 ms | p99 ms |
| ---: | ---: | ---: | ---: |
| 4 | 0.064 | 0.149 | 0.236 |
| 16 | 0.184 | 0.246 | 0.326 |
| 64 | 0.788 | 0.933 | 0.991 |
| 256 | 2.210 | 2.341 | 2.510 |

The built renderer ran on Windows in headless Chromium using SwiftShader. Across 32 real two-piece pointer moves, handler time was 0.2 ms median and 0.5 ms p95. These are CPU timings. They exclude GPU presentation, pointer-to-photon latency and large-scene rendering. A separate browser run measured 9.29 s and 5.32 s to repair, 8.79 s to join and 4.70 s to check the reopened result. Its process tree peaked at 1,143 MiB summed RSS sampled every 200 ms, including shared pages. Concurrent test load can affect results.

- Frozen install, root build and Studio strict type check and Vite build passed. Production tests passed 66 with two optional Siege Lines relief files absent. The Studio suite passed 36 with the private and million-facet controls enabled. All three portable packaging unit tests passed.
- Built renderer checks covered the exact workflow, offline policy, stale previews, failed source integrity, delayed and cancelled jobs, prior cut and join workflow, projects, catalog, finishes, placement, recovery and dense tray. One flip-back screenshot comparison failed intermittently. The Z assertion passed and three subsequent runs of the same test passed. No visual assertion was removed.
- Source QA only. Native delivery and physical or subjective acceptance remain open. Keep private evidence in REPORT_DIR. The regression test names identify local inputs, with no model data or screenshots bundled.
