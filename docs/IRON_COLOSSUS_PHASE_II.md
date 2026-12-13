# Phase II | Physical qualification hold

> Historical handoff. For the installed Windows release, current limits and workflow, see [Production](PRODUCTION.md).

Stacked on #58 at f3dae81f96a64080e66286f457d8c2e76d9d6972. No application, launcher, library, validator or production limit changes. No print sent. Owner audition is pending. Defer the interactive prototype until the audition. A cut preview is the preferred next experiment because several intact-looking sources failed solid intake and placement alone cannot show retained material.

## Minimal pack

Use the local Pack/Start Here.html, or copy [the blank owner form](physical-checklist.html) beside the generated STLs. Print each file as one plate at 100%, supplied orientation. Both small plates should pass before committing to East. All three use the same nozzle and material so the tests measure the foundation process.

| Plate | Shells | Layers | Time | PLA Basic |
| --- | ---: | ---: | ---: | ---: |
| Seat and rectangular foot gauge | 2 | 30 | 5m 09s | 1.71 g |
| Pocket halves and loose key | 3 | 20 | 7m 16s | 3.33 g |
| East with shrine seat and half pocket | 1 | 208 | 2h 19m 47s | 115.06 g |

Bambu Studio 02.09.01.70 CLI, A1 0.4 mm, 0.20mm Standard @BBL A1, Bambu PLA Basic @BBL A1, textured PEI, 220/65 °C, 15% grid, 2 walls, 5 top and 3 bottom layers, 0.075 mm elephant-foot compensation, no supports or brim. All sliced without warnings. Times are G-code header estimates. No hardware result is implied. The gauge tests a 13.246 × 8.228 mm envelope at 1.6 mm insertion. It cannot prove actual sculpt seating, support removal or large-plate warping. The seam uses a 20 × 8 × 1.8 mm key in a 20.4 × 8.4 × 1.95 mm pocket. Both coupons use the #57 adapter dimensions. East is the unchanged #58 export.

## Windows limit study

Windows 11 Pro, i7-8700, 31.9 GiB visible, Python 3.12.9, Manifold 4.0.0 and NumPy 2.5.5. One observed run per workload. No exact BA-245 original or authenticated checksum was recovered from the local sources, handoff or connected archive search. The exact BA-272 shrine is smaller. These are local workload analogues, never a claim of BA-245 clearance.

The app and service cap combined inputs at 62,914,560 bytes. The loopback test sent a deliberately invalid exact-limit payload, which entered validation and failed SHA checking. One byte more returned HTTP 422 before body transmission. Every oversized production request was header-only. The separate offline probes read entire files under the existing Windows Job Object limit and 90 s deadline. No large input was sent through a modified production endpoint. Values below include child startup. Memory is Windows peak job commit, not process RSS. Solid intake ends before any edit, export or readback.

| Real workload | Facets | Stream s / MiB | Solid intake s / MiB | Result |
| --- | ---: | ---: | ---: | --- |
| Crate | 4,692,184 | 3.017 / 28.8 | 10.309 / 1514.6 | Full count, inspection only |
| Bunker | 3,196,384 | 2.153 / 29.2 | 2.245 / 139.1 | 279 degenerate |
| Trench | 3,015,794 | 2.040 / 29.1 | 2.114 / 132.8 | 13 degenerate |
| Stone ruin | 3,010,130 | 2.027 / 28.9 | 2.102 / 132.6 | 6 degenerate |
| WarLayer corner | 2,989,170 | 2.064 / 29.1 | 7.232 / 975.4 | Kernel altered input facet count, refused |
| Debris A | 1,491,080 | 1.198 / 28.9 | 3.253 / 294.2 | Open, misoriented or non-manifold edge |
| Near-cap source | 1,250,802 | 1.068 / 29.0 | 1.090 / 71.4 | 12,000 degenerate |
| Debris B | 700,955 | 0.758 / 28.4 | 0.826 / 53.2 | 4 degenerate |
| Damaged barrels | 592,252 | 0.690 / 28.7 | 1.656 / 213.8 | Full count |

Two larger ASCII sources (399,749,906 and 258,149,792 bytes) failed binary length validation in 0.380 and 0.371 s, both about 24 MiB. No automatic conversion. The real under-cap barrel extraction returned 200 with 592,252 faces at 3.255 s and 214.1 MiB. Near-cap and Debris B requests returned 422. Pre/post input SHA, byte length, count and successful result SHA checked. No partial candidate accepted.

### Controlled repeats

These are explicitly synthetic disjoint copies of one licensed workload. Two copies (59,225,284 bytes) passed the normal service, which intentionally extracted one 592,252-face component in 5.034 s, 557.6 MiB. Three copies (88,837,884 bytes) were refused by the production gate. Offline extraction under the same memory budget recognized all three, returned one in 6.594 s at 808.2 MiB and passed output digest checks.

Twelve copies (7,107,024 facets, outside preview limits) streamed at 4.419 s and 29.1 MiB. Solid intake exited 0xC0000409 without a receipt after 19.980 s. Windows reported 2,145.3 MiB peak job memory against the configured 2,048 MiB. The job is assigned after interpreter startup. This observation does not prove a specific allocator failure or a strict whole-process ceiling. No geometry was published. A subsequent normal request completed in 3.240 s.

Keep both caps. Chunked transport already exists in the server. Blockwise scanning works for validated binary inspection. It does not bound global indexing, connectivity, Boolean output growth or revalidation. Cutting chunks independently would break shared topology. Do not generalize one successful extraction to arbitrary solids. Before reconsidering, measure the full process tree from creation, capture job limit notifications, qualify actual permitted BA-245 bytes and benchmark worst-case operation and output sizes in isolation.

## Source and licence review

The local placement ledger verifies nine placements against eight SHA links and five processed receipts, including the barrel cut reused as a new source. No affirmative ND restriction was found on processed exports. WarLayer's packaged notice states BY-NC 3.0. The [Smithsonian scan](https://commons.wikimedia.org/wiki/File:Cosmic-buddha-laser-scan-150k_(Smithsonian_Institution).stl) is CC0. [CQIndustry](https://github.com/medicationforall/cqindustry/blob/c5830783dc7c8743d9d787698dc1a5bb0c7a79bc/LICENSE) supplies Apache-2.0 repository terms. [OpenForge guidance](https://github.com/MasterworkTools/openforge-tutorials/blob/master/license.md) varies by channel. Keep the GitHub colonnade private pending file-specific clarification. No BA-184 derivative or artist STL is in this pack or commit. The full scene ledger remains local.

## Reproduction

Use the Phase I pinned Python environment and frozen pnpm install. Use a fresh private output directory outside Git with Pack and Evidence subdirectories. The input root contains East.stl and plinth/report.json. Copy docs/physical-checklist.html into Pack. The slicer harness records local presets and settings under Evidence. It makes no printer request.

    node --import tsx scripts/physical-pack.mts INPUT_ROOT OUT/Pack
    python -B scripts/check_physical_pack.py OUT/Pack
    python -B scripts/qualification_slice.py OUT/Pack/01-Seat-and-gauge.stl
    python -B scripts/qualification_slice.py OUT/Pack/02-Seam-and-key.stl
    python -B scripts/qualification_slice.py OUT/Pack/03-East.stl
    python -B scripts/qualification_limits.py ORIGINAL_STL ...
    python -B scripts/test_colossus.py -v
    pnpm test
    pnpm build

The limit harness submits under-cap sources for temporary component extraction. Use only permitted inputs. The separate qualification_repeat.py takes the digest-pinned local barrel source and deliberately stresses a disposable worker to failure. Reserve a quiet test machine. No repeated job is needed for ordinary use. The private evidence index and draft review identify the tested Git revision.
