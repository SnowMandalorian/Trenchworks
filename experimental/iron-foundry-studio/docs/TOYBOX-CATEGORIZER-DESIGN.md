# Toybox categorizer: local scan and calibrated suggestions

**Plan only, against frozen `6e219fc`.** No provider exists in this slice; no
library scans, image uploads, keys, or conversion changes were performed.
The Shelf, source-folder permissions, and immutable SHA-256 identity stay in
charge. Start with a local-only slice; an optional cloud evaluator is a later
decision, not an automatic fallback.

## Local pipeline

1. **Inventory metadata first.** Reuse the approved folder scanner and Shelf
   index; do not expand grants, follow out-of-root links, fetch online-only
   Drive files, or open every listed entry. Work from a bounded queue containing
   Shelf hashes and metadata-only source candidates. File dates and names are
   discovery clues, not a claim about content or revisions. On deliberate
   sample/render selection, read through the existing scoped source bridge;
   require a fresh grant and compute SHA-256 from actual bytes. A changed byte
   hash creates a separate revision, never silently changes a saved scene.
2. **Audit a stratified local sample.** Independently hand-label a sample across
   roots, creators, ambiguous names, exact duplicates, modular variants, supported
   figures, and unknowns. Label only what rendered geometry or trusted catalog
   evidence supports. Freeze a rubric and examples before writing questions.
   Split by hash and apparent kit/creator, not random rows, so alternate
   versions do not leak into held-out validation. Keep adjudicated labels and
   their evidence local; ambiguous is a valid answer.
3. **Render on demand, locally.** Reuse the Shelf preview/raster path when
   possible. A deterministic neutral-background strip can show consistent
   front, three-quarter and top views; label views in UI, not with private
   filenames in pixels. Never reinterpret the display proxy as full-resolution
   geometry. Proposed keys:
   - `thumb:<sha256>:<renderVersion>` → encoded strip, digest, dimensions.
   - `result:<sha256>:<renderVersion>:<stripDigest>:<questionVersion>:<modelCode>`
     → structured observations, per-question outcome, provenance, usage and time.
   Metadata scan records are separate from caches; no path, grant ID or filename
   enters an external payload/key. A changed prompt, orientation recipe or
   provider model invalidates its exact results, not the original asset.
   Use small, byte-capped thumbnail/result stores with LRU eviction, a bounded
   worker queue, cancel support, and coalescing by exact keys; publish only if
   source revision and request key still match. A revoked or unreachable
   source becomes unavailable and is not retried or remotely submitted.
4. **Prefer local evidence.** Reuse `toyboxIntelligence.ts` and
   `toyboxSemantic.ts`; keep model suggestions in a separate, derived layer.
   `updateToybox` owns manual overrides, including explicit empty tags; neither
   reclassification nor eviction can write them. Removing an override restores
   suggestions. Show each result's evidence: measured extent, catalog clue,
   local shape heuristic, or optional visual suggestion.

## What we will (and won't) claim

- Ask about independently useful categories and roles such as walls, corners,
  junctions, entrances, ramps, bases, intact/damaged variants and scenic
  accents. Role tags can overlap. If the best two answers are close,
  confidence is uncalibrated, or sources materially disagree, abstain to a
  review queue rather than applying a confident-looking badge.
- The optional classifier never sets dimensions, A1 fit, physical clearance,
  source identity or genuine mating. Nominal A1 fit uses finite positive
  measured as-imported extents within the 256 mm cube, without rotating,
  allowing for brim, or certifying printability. Clear opening stays
  **Not measured**. Apparent set means **not verified to mate**.
- Set per-label auto-badge thresholds on calibration, then require at least
  95% observed precision on independent held-out data before enabling the
  badge. Report per-label TP/FP, denominators/confidence intervals, coverage
  and abstentions; targets with fewer than 30 held-out predicted positives
  stay review-only. Re-evaluate thresholds when model code, questions, or
  thumbnail recipe changes. Local heuristics and provider scores are not
  interchangeable probabilities.

## Optional provider boundary and cost

**Off by default.** No network implementation in the local slice. Before any
real-library thumbnail is sent, require a separate owner decision accepting
the current handling terms after disclosure, or a separately documented,
approved paid arrangement resolving those terms. Recheck model-specific
retention, residency and project terms then. Do not imply that turning on
billing disables caching or that Preview provides zero retention. During
Preview Google documents project-scoped derived media caching in memory for
up to 24 hours and no US/EU data residency commitment. No STLs, filenames,
paths, EXIF, account metadata, credentials or labels derived from private
filenames in the request. Provide per-run asset count, cost ceiling, explicit
opt-in, cancel, no automatic retry after cancellation, and a local-only
fallback. Synthetic imagery is sufficient to validate network denial now.

[Model limits](https://docs.cloud.google.com/gemini/platform/models/gemini/decision):
1–1,000 structured questions on one shared input, up to 262,144 input tokens.
Billable tokens cover media plus question text; no output-token charge.
No Count Tokens API for this model: measure returned usage per request on
synthetic strips in a later authorized pilot, not a guessed fixed image rate.
[Standard rates](https://cloud.google.com/model-garden/pricing):
global $0.10 / million input tokens; non-global $0.11 / million.
No model-specific free tier verified. Estimate
`unique uncached strips × observed input tokens/strip ÷ 1e6 × rate`
plus a retry margin. Illustrative only: 10,000 strips at 2,000 tokens each
would be $2.00 global or $2.20 non-global before retries. Do not count a
local cache hit as a billable request.
[Decisions data handling](https://docs.cloud.google.com/gemini/platform/models/capabilities/decisions)
is distinct from [Cloud data governance](https://docs.cloud.google.com/gemini/platform/resources/zero-data-retention).

## Synthetic acceptance, before real sampling

| Fixture | Required result |
| --- | --- |
| 3,000 metadata-only rows, offline stub, no opted-in files | No source geometry reads, outbound requests, or credential lookup; bounded heap/queue and unchanged originals. |
| Equal bytes under two granted names; then replace one path with different bytes | One render/result for exact duplicate, separate new hash on replacement, prior saved scene resolves to prior bytes. |
| Exact key, changed question/model/recipe, cancelled or out-of-order work | Exact hit only; stale jobs cannot publish; cancellation prevents subsequent reads; corrupt cache misses safely. |
| Revoked root beside readable sibling | Affected root unavailable and no further reads from it; independent grant remains usable. |
| Duplicate tile silhouette, vague filenames, known corner, base-shaped scenic prop | Review-only on conflict/low confidence; no inferred mate or clearance; visual tag cannot change bounds or A1 result. |
| Manual category and explicitly empty tags, followed by recategorization and reload | Both overrides persist; clearing one restores only its suggestions. |
| Mock provider configured while opt-in absent/expired; denial and over-budget | Zero network calls. No fallback transport. No real assets in tests. |

**Delivery order:** local inventory/preview harness → local hand-audit and
rubric → held-out local baseline → only with separate approval, a synthetic
usage/contract pilot and a later real-thumbnail decision. Do not make the
optional evaluator a dependency of import, browsing, manufacture or release.
