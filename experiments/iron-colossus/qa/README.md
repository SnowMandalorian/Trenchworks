# Independent QA | Iron Colossus

**Accept for experimental comparison, not for production.** Baseline `de06de5bb9c47f42b84867224ea0cf5577eb20d9`. No production code changes. Observations are hashes, metrics and diagnostic messages, not third-party meshes. Reacquire only under applicable terms. The hashes in [observations](observations) identify the tested bytes even if the experiment branches move.

## A common cut, not just three success flags

[medicationforall / CQIndustry](https://github.com/medicationforall/cqindustry/blob/c5830783dc7c8743d9d787698dc1a5bb0c7a79bc/stl/power_steel_frame.stl), 195,732 facets, SHA-256 `544b594bb2a301407e6cfd22f2571a11a2156e11d82385620f6f50a7fc751c4f`. All engines used the same original mm coordinates, +Z plane through (0,0,8.125), retained upper side. **No grounding or simplification requested.** The oracle integrates signed volume directly over the fraction of each source triangle above the plane, using an apex on that plane, and derives cap area by projected flux. It uses none of the three kernels.

| Route | Facets | Volume mm³ | Cut face mm² (magnitude) | Seconds | Sampled process tree MiB |
|---|---:|---:|---:|---:|---:|
| Source oracle | — |12585.589859|199.250799|—|—|
| Native |123158|12585.589860|199.250789|0.727|131.9|
| Browser |128892|12585.589858|199.250789|1.069|not measured|
| Blender |129252|12585.589147|199.250801|3.165|504.6|

One final sequential run on shared Linux x86-64, AMD EPYC 9V74, 9 CPUs available, 10,206,448 KiB visible RAM. CLI wall includes startup/staging through exit; sums of RSS sampled roughly every 10 ms can double-count shared memory and miss spikes. Browser is **Run → ready** in an already open page, excluding upload selection, launch and download. Do not rank these clocks as identical work or extrapolate to Windows. An earlier full pass gave the same three output hashes.

- Each file is finite, nondegenerate and has exactly two opposite directed uses per edge. This is not proof against self-intersections, intersecting shells or fine detail loss. Distinct facet counts are not evidence one engine is more faithful. QA uses 0.0001 absolute plus 1 ppm relative for integral parity and bounds against native; cap detection ±0.00005 mm. Initial exact-plane test failed on Blender: min Z 8.1250038147, so exact equality found zero cap. **Revise** downstream seam comparisons to use measured tolerances, not exact equality across kernels. This does not permit weakening exact intra-file edge pairing.
- All three rejected wrong source SHA, then aborted without a visible output (CLI 150 ms worker timeout, browser Escape), then succeeded on retry. Both CLIs refused overwrite; the prior file stayed byte-identical (clobber “published” in summary means prior path exists). Browser hid stale download on post-success mismatch. This is cancellation at startup, not proof of late cancellation during a dense Boolean. On faster hosts 150 ms can be too long to force an abort.
- **Reject as support-free prints:** unchanged `verifyStl` rejected all three steel cuts and the 329,036-facet CQ platform proxy bake on the 45° downward-face rule, before **and after** subtracting min Z in memory. A mathematically good edit is not a print certificate.
- **Accept as digital section candidates only:** both [OpenForge circle](https://github.com/devonjones/OpenForge/blob/5156fc7403e630505c27dbd59115b0f11628115e/modules/rise_of_the_runelords/skull_crossing/magic_circle/circle_floor_1.stl) gallery outputs passed the unmodified one-shell gate, which then rejected one deliberately removed face from each. Plate offsets reconstruct X=117 mm, gap 0 mm and opposing cap areas ±383.39999485 mm². Sum of measured signed volumes minus the reported adapted pre-split volume: +0.000977 mm³. At least 5.5 mm XY margin. The 211,656-facet side carries the artwork; the 36-facet extension tests a plain plinth seam, **not** cuts through ornament. Equal areas alone do not establish fit. Defer physical claims to slicer and test print.
- **Accept inspection only:** read-only SHA + finite coordinates + exact zero-area checks of St Hugh and [terriv](https://terriv.itch.io/tabletopstuff) wall4, corner1, corner4, supplyCrate1 (in order). 102,272 / 251,428 / 1,013,804 / 2,127,948 / 4,692,184 facets yielded **0 / 6 / 12 / 149 / 0** degenerate faces. Timings in intake.jsonl include neither indexing nor topology. Never call the largest scan an edit or 5M+ qualification. The independent scanner rejected truncation and NaN and detected one forced collinear face. No derivatives produced in this scan.

Prioritize strict native jobs for repeatable solid operations, browser previews and bounded edits, optional Blender authoring. Retain explicit working-copy status; never auto-promote failed solids. Defer workstation performance, general nozzle fidelity and artwork review; this focused audit did not qualify those.

## Repeat in an isolated combined checkout

Tested local lane heads: native 1a0dd23 (manifold3d 4.0.0, NumPy 2.5.5), Blender 6561257 (4.5.17 LTS), browser 713122f (manifold-3d 3.5.1, Chromium 158.0.8127.0, worker bundle SHA-256 45a734c1cdd5dcc0f99b29e95968981028e83e56becd7965f77f382bd3555591), proxy 9021bf6. Gate file SHA-256 0116374427753d1581b5412dade9a54f30cacc23a1a4983dfa274db95bc6d059.

Use the browser lane's frozen install and isolated Vite build first. Use Python 3.11+ without -O (tested 3.12.16, numpy 2.3.5, psutil 7.2.2, playwright 1.62.0), a separate native Python per its README, and Node 24.24.0 + tsx. Use absolute private paths outside Git. OUTPUT must not exist. Set STEEL, OUTPUT, NATIVE_PY, BLENDER, CHROMIUM, SECTION (circle-gallery-base folder), PROXY (platform bake), and desired scanner inputs. The comparison serves only the isolated browser bundle over temporary loopback.

```sh
LAB=experiments/iron-colossus
Q=$LAB/qa
python "$Q/test_intake.py"
python "$Q/intake.py" "$HUGH" "$WALL" "$C1" "$C4" "$CRATE"
python "$Q/compare.py" "$STEEL" "$OUTPUT" --python "$NATIVE_PY" \
  --native "$LAB/native/native.py" --runner "$LAB/blender/run.py" \
  --blender "$BLENDER" --dist dist/colossus-browser --chromium "$CHROMIUM"
python "$Q/section.py" "$SECTION"
node --import tsx "$Q/gates.mts" "$OUTPUT/native.stl" "$OUTPUT/browser.stl" \
  "$OUTPUT/blender/candidate.stl" "$PROXY" "$SECTION/part-001.strict.stl" "$SECTION/part-002.strict.stl"
```

The gate command reports rejections as observations, asserting positive and punctured controls for strict section files. See [summary](observations/summary.json), [production checks](observations/gates.jsonl), [seam measurements](observations/sections.json) and [inspection](observations/intake.jsonl).
