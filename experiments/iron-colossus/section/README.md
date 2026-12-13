# Colossus: cut an exhibition master into print-bed sections

An opt-in **command-line experiment**, not a new workspace, browser integration or release. Uses the project's pinned Manifold WASM in Node. Input is one trusted, hash-pinned, Z-up millimetre **binary STL original** and a JSON recipe. Output is one STL per independently grounded plate, the inverse translation for assembly, and a receipt. The guided chassis and all production validators are unchanged. No gameplay assumptions, remeshing, scaling to fit or hardware access.

## Run

From the repo root with the usual frozen pnpm install:

    node --import tsx --test experiments/iron-colossus/section/section.test.mts
    node --import tsx experiments/iron-colossus/section/section.mts recipe.json original.stl NEW_OUTPUT_DIRECTORY

Independent second implementation for validating serialized bytes (Python + NumPy, no WASM):

    python experiments/iron-colossus/section/audit_test.py
    python experiments/iron-colossus/section/audit.py NEW_OUTPUT_DIRECTORY --write new-audit.json

These commands also constitute the Windows handoff; only Linux was executed. Use PowerShell Get-FileHash for the original SHA-256. STL is unitless: measure and confirm mm first. Inputs are full-resolution original bytes, not a preview. Caller must resolve the correct master/provenance; a declaration is not proof of lineage. Original is opened read-only. Generate a NEW output directory per job. No remote services or printer control. Do not publish private originals, outputs or paths.

## Recipe

    {
      "format":"colossus-section/1","sourceRole":"original",
      "sourceSha256":"<lowercase 64-character SHA-256>",
      "sourceUrl":"<original creator URL>",
      "bedMm":[256,256,256],"marginMm":[5.5,5.5,5.5],
      "removeBelowZ":0.30,
      "foundation":{"outline":[[-6,-4],[176,-4],[192,6],[275,6],[281,15],[281,60],[256,83],[158,83],[147,104],[-6,104]],"bottomZ":-2.8,"topZ":0.75},
      "seams":[[117],[],[]],"measureFaceRetention":true
    }

Operations in order: hash/parse exact original → validate positive Manifold solid → optionally trim off old base (retain Z >= removeBelowZ) → optional rectangular crop (crop.low/high in world space) → optional union onto a new irregular-footprint foundation → section → ground each part and serialize/recheck. Foundation requires a single counter-clockwise simple XY loop and actual positive-volume overlap. The example is for a specific 100 mm floor asset; adjust all numbers for your own measured geometry. This is a customizable exhibit base, not a parameter change to Trenchworks' canonical chassis.

Absent explicit seams, splits are balanced along each oversized axis. Supplying all three lists puts assembly seams where you want; crossing the art is not mandatory. Sections must fit usable dimensions (nominal minus twice the reserve on each axis), default 245 mm per axis. XY origins reserve the specified bed margin, Z grounds each part at zero. This is a conservative envelope, not a guarantee about skirt, purge, clamps or supports. The default **64-cell output budget** is adjustable with maxPieces; it limits number of outputs, not input triangle count. Each part is on its own virtual plate. Positive-volume closed single-shell outputs must pass the unchanged verifyStl (including native 45° overhang rule) to receive “strict”. Otherwise default job is rejected. An explicit allowReviewCandidates:true emits separately named review-only files, never certified results. Unusable source solids or degenerate source triangles fail closed; there is no hidden repair. Output checks in audit.py detect corrupt or nonmanifold bytes even if production verifyStl stopped on an earlier overhang. A passing audit of a review-only mesh **does not** clear its overhangs.

Reports record source hash, operation parameters, source/adapted counts/bounds/volumes, seams/gap/mating cap areas, material conservation, part dimensions, inverse assembly translations, output hashes, strict gate status and process timing. Optional exact face retention compares unique unordered vertex triples in world coordinates, prior to plate relocation/float32 serialization. Not all unchanged coplanar triangles are guaranteed preserved: a kernel may legally retriangulate. The raw-source metric excludes faces touching any cutting plane or the height band of a new foundation. The adapted metric isolates the section cuts themselves. The independent NumPy route checks serialized exact edge incidence/winding, degeneracy, positive volume, bounds, overhang count and paired world-cap balance. None establishes physical printability, non-adjacent self-intersections, full contour equality, or registration fit.

## Actual measurements (not desktop estimates)

Node 24.24.0 / Manifold 3.5.1, Linux cloud workstation. Single independent runs under parallel load, not statistically stable. RSS is whole-process high-water including JS and WASM; does not include separate Python auditing. Geometry below is privately supplied artist work, not committed. No artist geometry can be reconstructed from these summaries. Test recipe, source attribution, machine-readable reports, SHA-256 and full demonstration parts remain in the private owner package.

| Demonstration | Source facets | Result | Time / peak RSS | Raw source triangles preserved outside edited regions* |
|---|---:|---|---|---:|
| Ornamented floor + irregular 287 × 108 mm exhibit foundation; hand-picked off-art seam | 211,640 | 2 strict; both independent byte audits pass | 8.34 s / 573 MiB | 211,630 / 211,630 |
| Same floor, cut through the medallion | 211,640 | 2 strict; independent byte checks pass | 9.96 s / 507 MiB | 210,245 / 210,245 |
| Textured timber footbridge | 79,886 | 2 review-only: overhangs; no open or multiply-used serialized edges | 3.54 s / 326 MiB | 74,340 / 74,343 |
| Engraved Celtic floor | 76,368 | 2 review-only: overhangs; serialized topology passes | 3.57 s / 310 MiB | 72,048 / 72,813 |
| Gothic arch | 23,784 | reject both; serialized audit finds degenerate geometry on one and high-incidence edge on the other | 0.78 s / 128 MiB | 21,341 / 21,411 |
| Sculpted colonnade | 17,146 | rejected on degenerate source triangle; no attempted repair | not timed | — |

*Exact pre-serialization triangle identity, not a nozzle-specific distance threshold. Missing identical triangle triples do not necessarily mean a damaged surface. The off-art seam produced **123 × 108 × 12.292 mm** and **164 × 108 × 3.55 mm** components, seam x=117 mm, 383.4 mm² on both sides, measured zero gap and zero volume residual. For comparison an asymmetric 490 mm L-shaped control automatically produced two 245 mm sections; a 984 mm² shared face, zero nominal gap, zero volume loss. Source hash mismatch, proxy declaration, truncated data, empty crop, no-overlap foundation, zero/self-crossing outline, invalid seams and count budget are failure cases. Tests cover representative controls and intentional invalid geometry.

## What remains unqualified

No physical prints, slicer toolpaths, clearance/adhesive coupons, multi-material joints, toolpath review or Windows qualification. No connectors in this experiment. Print the two sections with the recorded orientation; inspect first-layer contact and relevant overhangs in Bambu Studio; the flat seam has **no designed clearance or keys**. Do not declare a fit until measured physically. No scene auto-layout; compare the other backends before routing multi-million-facet jobs here: STL reading uses a bounded input block, but indexing, Boolean work, optional face fingerprints and cap audits are **not** constant memory. Sequential jobs in separate processes and outside timeout/memory control recommended. Whole-process interruption may leave a staging folder; no completed-output directory appears until validation and rename. Keep inputs on trusted local storage and use one owner per output directory.

## Supplemental: Cathedral of Ash local adapter pilot

`adapter.mts` is a separate, bounded engineering demonstrator for a 360 × 240 × 4 mm exhibition base. A straight new-material seam at x=180 avoids every scenic seat. Both 180 × 240 mm base halves fit the default usable envelope. Three local socket floors sit at z=40 mm (lip top z=41.6); the remaining base is NOT a solid 40 mm-high berm. The separate art study is not a ready-to-print assembly. One shallow recessed loose location key is optional and deliberately nonlocking. No game or combat layout criteria.

    node --import tsx --test experiments/iron-colossus/section/adapter.test.mts
    node --import tsx experiments/iron-colossus/section/adapter.mts RECIPE.json NEW_DIR
    python experiments/iron-colossus/section/adapter_audit.py NEW_DIR

Input JSON uses format `colossus-diorama-adapter/1` and an array `seats`. Each seat has `name`, `centerXY` in mm, `topMm` (lip), `zRotationDeg` (0/90). An `actual-binary-stl` seat requires `path`, `expectedSha256` and optionally `sourceUrl`, `creator`, positive `uniformScale` or `targetHeightMm`. Its measured foot band includes intersections of triangles with the top of the band, not only vertices. Original SHA is rechecked on both streaming passes. The source should be already Z-up; this tool doesn't infer orientation. Set `placementOriginXY` to apply a model translation rather than nominate the pocket centre. A `report-envelope` seat instead requires `reportedSizeXY` plus a report reference; **no inferred asset hash or compatibility claim**. Default clearance per side is an uncalibrated 0.20 mm. Source is never baked into these demonstration base/coupon STLs. The rectangular pocket fits a bounding envelope, not a sculpt-specific snap, and does not prove physical insertion.

Actual run: hash-pinned 150,000-facet art scan, Z-up, exact uniform scale 0.03, ground Z then translate (+243,+172,+40). Source footprint at the bottom 1.6 mm yielded a 13.6457 × 8.6279 mm pocket centred (243.0570, 171.3574). Independent serialized-byte re-read found approximately 0.20 mm per-side clearance on the key, a paired 943.620 mm² cap and negligible numerical plane gap. All two plate parts, three seat coupons and loose key pass the existing strict STL verifier. The two architectural seats in this recipe use the supplied catalogue's reported maximum envelopes; these **did not fit** the different artists' display stand-ins. Print/measure a seat coupon before making the full base. No slicer run, physical print, connector interchangeability or flatness guarantee. The base uses simple bearing pads rather than a trench or finished diorama, and does not replace the chassis.

The private supplemental ZIP contains the recipe, reassembly translations, per-source evidence, coupon test/validation reports and filenames. Experimental JSON inputs are trusted local files; use a separate process and memory limits for untrusted inputs. The rest of the app never calls this CLI.
