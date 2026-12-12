# Blender feasibility • December 12, 2026

Linux cloud VM, Blender 4.5.17 LTS (2f5ec98689b8), factory startup, 2 threads.
Shared host load; no Windows, physical printer, GPU acceleration or peak system
memory claim. Wall times include the outer Python launch, SHA-bound staging,
Blender start and exit and STL reinspection where applicable. Peak KiB is Linux
`getrusage(RUSAGE_SELF).ru_maxrss` inside Blender, not cgroup usage. No cgroup
memory controller was visible. Inputs and rendered data stay outside Git.

**End-to-end controls:** 8/8 tests passed through run.py (14.255 s alongside other
work). Includes malformed input, changed hash, duplicate-face preservation for
inspection, winding repair, component selection, reflection, transformation,
grounding, capped cut and crop, overlapping-solid union and difference with
known volumes, plus a forced timeout and clean retry.

**Real mesh jobs.** [CQIndustry](https://github.com/medicationforall/cqindustry/tree/c5830783dc7c8743d9d787698dc1a5bb0c7a79bc/stl)
by medicationforall. Input power_steel_frame.stl SHA-256
`544b594bb2a301407e6cfd22f2571a11a2156e11d82385620f6f50a7fc751c4f`
has 195,732 triangles. Each row starts with the original. XYZ millimetres.

| Operation | Validated re-read triangles | Wall s | Peak KiB |
|---|---:|---:|---:|
| Translate (+1,+2,+3) | 195,732 | 1.38 | 303,992 |
| Keep Z ≥ 8.125; ground | 129,252 | 2.95 | 552,544 |
| Crop [-76,-38,-36] to [49.234,38,41]; ground | 130,488 | 3.82 | 495,064 |
| Extract component 0; ground | 21,724 | 1.75 | 438,096 |

The capped cut's signed volume was 12,585.589 mm³ and output SHA-256
`1fa8df52636da2fe85ded20c011002ef88eab1d4abb7a596cc7909d1498fb5e3`.
Measured minimum Z before grounding was 8.1250038, not exact decimal arithmetic.
Other positive controls: ring_conduit.stl (14,344 facets) cut at Z ≥ 1.125 and
grounded produced 15,316 facets plus the 800×800 Cycles image in 10.36 s,
835,440 KiB. None of these edge-and-volume passes qualifies a print.

**Failures matter.** Exact union, subtraction and intersection of can_platform.stl
and wall_corridor_wall_greebled.stl in their source positions yielded empty meshes
and were rejected in 3.89, 2.75, 3.18 s respectively. Both operands individually
passed the preliminary edge check. This does not identify the solver's cause.
Do not silently retry with approximation; compare another backend and inspect
input self-intersections first. Crop and cut using exact box tools succeeded.

**Read-only path.** Two [terriv](https://terriv.itch.io/tabletopstuff) terrain
samples, wall4 and corner1, lost 5 and 45 facets during Blender's native import
despite validation being disabled. Bare inspectOnly therefore audited the original
251,428 and 1,013,804 faces via the raw fallback. Wall 1.14 s / 313,928 KiB,
5 branching edges and 6 zero-area faces. Corner 3.03 s / 487,628 KiB, 45 branching
edges and 12 zero-area faces. Neither is promoted to editable geometry. Larger
runs were left to the other lanes to limit concurrent memory pressure.

**Process reuse.** Three individual ground-and-export jobs on ring_conduit.stl
took 0.87, 0.61 and 0.97 s wall (2.45 s total). One `--repeat 3` job took
0.86 s including launch (internal 0.123, 0.069, 0.083 s), ending at 258,568 KiB
versus 256,728 KiB maximum cold. All six exports had the same SHA-256.
This tiny repeated workload does not prove stable long-lived memory use.
Prefer isolated jobs, optional finite batching for small repeated work,
and the existing browser for interactive previews.
