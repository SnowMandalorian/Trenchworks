# Trenchworks Recovery — Initial Assessment (Eve, 2026-12-12)

> Historical handoff. For the installed Windows release, current limits and workflow, see [Production](PRODUCTION.md).

## Honest capability assessment (before work)
Eve alone, no-tradeoff: repo/PR/docs audit via GitHub, asset-archive audit on disk, existing-solutions research, bounded docs/hygiene PR on isolated branch, Codex remainder prompt, shareable package.
Eve cannot credibly do alone: Windows native preview audition, Bambu slicing on owner machine, physical print/fit/adhesion/support removal, owner artistic audition, merging stacked drafts, licence legal advice. Those are gated, not faked.

## A. Reconstructed intent
Personal, local-first diorama construction for 40K-scale display/enjoyment (not gameplay/tournament). Compose existing free sculpted STLs (provenance/licence preserved, no purchases, no redistribution of ND/private) into believable, printable scenes; optional 120×120mm tile / 58mm trench chassis alongside freeform. Success = owner opens app, browses real shelf, places dense assets fluidly, exports qualified print pack, prints pieces that fit — without Blender expertise.

## B. Current reality (verified)
- main `de06de5` (2026-12-12): four workspaces — tile editor, Battlefield, Iron Foundry, Field Studio. React19/TS/Vite/three.js/manifold-3d WASM/meshoptimizer. 16 test files in `pnpm test`; browser tests outside CI; CI Ubuntu+Windows on PRs to main only.
- 28 open PRs, 27 drafts, 0 issues. Iron Colossus prototypes #48–55 parallel CI-green vs main; stack #56→#57→#58→#59, top three layers ZERO CI runs (ci.yml targets main only) — "clean" = mergeable, not tested.
- Black Archive: 286 catalogued, 87 downloaded + 13 partial + 4 library-only, 104 dirs / 555 files / ~4.26GB, SOURCE.txt provenance. Only 22/50 showcase + 12/50 curated local; trench spine (Udos/Sapperware) not local; no asset evidenced manifold-checked/sliced/physically tested in archive folders.
- Physical qualification unproven everywhere (magnet fit, adhesion, supports). Siege Lines scenic variants rejected by own checks.

## C. Critical findings (ranked)
1. **Integration debt is the product risk, not features.** 27 drafts, superseded lanes (#45/#46) still open, stack without CI. Owner cannot tell what is real.
2. **Docs contradict code.** AGENTS.md describes Phase1/2 lanes long merged; RELEASE_V02 historical-as-current; IRON_FOUNDRY vs IRON_UNITY persistence/ports conflict; verification pinned to old baselines (58/63 tests, fa7c80f) not main.
3. **Asset breadth over core.** 66/100 local are "discovered" tier; Cathedral dominates, Western Front spine 42MB and incomplete. Catalogue has NO licence field; schema drift, inconsistent hash semantics, stale start-here ("0 downloaded").
4. **Licence gate missing in product.** ~18 ND, 15 unknown, Cults Private/MakerWorld Standard in archive. Private printing mostly fine; digital derivative/bundle/share is where it bites. Licence must gate geometry ops, unknown=blocked.
5. **Reinvention risk contained but real.** Stack correctly reuses Manifold/three.js; danger is drifting into Blender-lite/Tinkercad-dense/own slicer. Defensible layer = provenance shelf + proxy composition + diorama semantics + print qualification → Bambu.
6. **Verification theatre risk.** Test counts cited from branches/baselines; browser tests not in CI; slice ≠ fit ≠ print success, docs sometimes blur.

## D. Alternatives / recommendation
Keep existing app; do NOT rewrite. Consolidate: (1) freeze new prototypes, triage 27 drafts keep/kill/merge; (2) CI on stacked PRs; (3) single source of truth docs; (4) asset shelf with licence+measured fields, finish trench spine; (5) one vertical slice: 5 licence-clean assets → compose → qualify → Bambu slice → physical coupon → owner audition. Reuse Blender helper/Bambu slicer/OpenSCAD cutters; build only shelf/composition/qualification layer.

## E. Execution plan
Eve now: this audit + repo docs PR (recovery audit doc, no code behavior change) + Codex prompt + package.
Codex/owner: draft triage/merge decisions, CI fix, Windows preview, physical coupons, licence UI gate implementation, vertical slice build.
Acceptance: main docs match main; every open PR has disposition; stack CI green or closed; one diorama physically printed and fit-checked.

## F. Decisions/blockers (owner)
Merge/kill authority for #48–59 and older drafts; physical printing; artistic audition; whether tile chassis remains core or optional (evidence: optional). No other owner input needed for Eve scope.
