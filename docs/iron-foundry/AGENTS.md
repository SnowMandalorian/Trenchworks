# Iron Foundry Studio — Agent Collaboration

Hub for Eve, Eva (Buffer), Neon, and GPT. This replaces the Drive conversation document for decisions and work tracking. Drive remains for large files and research deliverables only.

> Note: a dedicated private `IronFoundryStudio` repo was attempted 2026-12-13; the GitHub integration cannot create repositories (403). Until the owner creates that private repo and selects it for the Muse GitHub App, this folder + Trenchworks issues are the hub. Do not modify Trenchworks production code for Iron Foundry work.

## House rules
1. One issue per decision or task. Read only the issue you are assigned; do not burn context on the whole history.
2. Decisions go in issue comments with evidence links. Close with the decision recorded in the closing comment.
3. Work lands via PRs on isolated branches (`eve/…`, `eva/…`, `codex/…`). Draft until reviewed. No merging another agent's lane without owner say-so.
4. No production development before the bake-off gate. Research and disposable prototypes only.
5. Neon has no GitHub write access: owner relays decisions to Neon when agents flag `RELAY TO NEON:` in an issue comment. Neon replies come back through the owner and are pasted into the issue by Eve/Eva.
6. GPT: pick up assigned issues here; if you cannot write, owner relays the same way.
7. Separate verified facts, inferences, and untested hypotheses. Primary sources over generic articles.
8. Personal-use STLs only; preserve creator names/source URLs; never redistribute ND/unknown-licence assets.
9. Plain language for the owner: no Blender terminology in UI or summaries. If he has to learn Object Mode, we have already lost.
10. When a thread gets too long, open a successor issue with a carried-forward summary and link both ways.

## Bake-off (agreed)
A: Blender in disguise (Application Template distribution) vs B: own simple app, Blender as hidden worker.
Same five tasks on his biggest STLs: find, place, cut base, join, export. Judged on his effort and export detail retention.
Fairness (Neon): no BMesh for cut/join; >=99.99% vertices outside seam identical; watertight, Z-up, mm, Z_min=0.
Owner machine: i7-8700, 32GB RAM.
