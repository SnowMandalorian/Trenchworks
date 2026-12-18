# Iron Foundry: pinned source and future Windows qualification

**Source pin: Pass. Installer identity and native qualification: Unknown. Release: HOLD.** This packet pins source only. It does not select, build, retrieve, approve, or open an installer. No test on the owner's PC or physical print is implied.

| Role | Full Git commit | Full Git tree |
| --- | --- | --- |
| Frozen release line | `6e219fc0f364a84bbee6735c5e22a503ff8f4f47` | `cc4b1189d568537eed5e5a795fcdf5fb6734e4dc` |
| Integrated cloud test baseline | `411fab80f0ff39fc6ed797258e4f87792a11558b` | `6268a9fd685b64cd7fa9533c7f11937316eb1dc1` |
| Historical decision packet | `b098011a99444f12354bb60fb44b976f921229e7` | `2998eaf1655a68326780316a6ca7126b095e2f47` |
| Previous source proposal | `233597cf53735634d64661f8d366d47fb1e8793d` | `6c313ad5bd67d602c04fc0bdd51d5df33d7bd92b` |
| Candidate source for a future build | `0ca0ce83969a5fec513e6c4484326aedb057f91e` | `287cff5c84f47d89c98f9d2ce9b5527d34fd7277` |

The sprint integrator matched the staged Git tree to the published tree. Read-only GitHub comparisons independently confirm [frozen → tested](https://github.com/SnowMandalorian/Trenchworks/compare/6e219fc0f364a84bbee6735c5e22a503ff8f4f47...411fab80f0ff39fc6ed797258e4f87792a11558b) is seven commits ahead, zero behind, with 55 changed Studio paths; [tested → historical packet](https://github.com/SnowMandalorian/Trenchworks/compare/411fab80f0ff39fc6ed797258e4f87792a11558b...b098011a99444f12354bb60fb44b976f921229e7) is one ahead, zero behind, with four docs and one isolated synthetic inventory harness. Direct Git inspection confirmed [historical packet → previous source](https://github.com/SnowMandalorian/Trenchworks/compare/b098011a99444f12354bb60fb44b976f921229e7...233597cf53735634d64661f8d366d47fb1e8793d): 11 paths, including four docs, five tests/harness paths and two scan-service paths. `toyboxSources.cjs` adds a generated-capability-only branch; the normal grant path does not provide that capability. Its companion `toyboxSyntheticResume.cjs` is not included in the shipped module list. No production cap, renderer, native Resin2FDM worker, IPC or installer recipe changed. Recheck that the default scan stays unchanged and that the synthetic route is unavailable from the installed app. The official adapter already exists in the shared history; no PR #74 merge is required to obtain it.

Independently fetched and inspected [previous → proposed](https://github.com/SnowMandalorian/Trenchworks/compare/233597cf53735634d64661f8d366d47fb1e8793d...0ca0ce83969a5fec513e6c4484326aedb057f91e): exactly one direct child, nine changed paths (four docs, four test/harness files, and one generated-only scan helper). The compact receipt format uses compressed immutable segments plus an atomic manifest. Generated kill/recovery and corrupt-segment refusal are evidence for the test route, not permission or proof for the normal scanner. The renderer probe uses its own test build; the ordinary browser renderer was byte-identical and review-first in prior checks. No production renderer, normal scan entry, installer recipe, native adapter or IPC file changed in this delta. Preserve the ordinary grant cap and review requirement in any native qualification; do not infer Windows restart, native conversion or printing from these tests.

## Delta by risk

| Frozen → tested inventory | Why it matters for the exact future build |
| --- | --- |
| **10 renderer paths**: `index.html`, `main.ts`, `projectShelf.ts`, `shelf.ts`, `shelfInspector.ts`, `studioChrome.css`, `toyboxCollection.ts`, `toyboxLocalCategorizer.ts`, `toyboxPersistentSampleCache.ts`, `toyboxSavedCategories.ts`. | Current scope includes Tray discoverability, saved-work thumbnails, opt-in model suggestions, cached previews, and durable local category Apply/Undo. Test real Explorer drops, stale/revoked access, cache clearing/read counts, category precedence and reload, Table/Tray, save/reopen and exact export with references excluded. Renderer bytes differ; a successful earlier extracted app cannot qualify this build. |
| **10 package-directory paths**, all evidence tools or tests: receipt/rehearsal checks, miniature evidence/extraction helpers and synthetic controls. | These are not changes to Setup or portable recipes, runtime bridge, Blender runner or official adapter. Do not infer they were included in or executed by a future installed payload. The real licensed lifecycle, cancellation and destination controls still require native replay. |
| **27 Studio test paths and 8 docs**. | Test paths are coverage for existing behavior, not evidence of an installation; docs are not executable behavior. The additional five paths in `b098011` are likewise not runtime changes. |

On the tested source, 122 unit tests passed (one optional fixture skipped), five Chromium flows passed, and six offline receipt rehearsal tests and five synthetic miniature extraction tests passed. The isolated Linux inventory harness recovered twice and found exactly 25,650 synthetic model paths among 27,000 fixture files. None of these results proves native installation, File Explorer drops, genuine library capacity, licensed worker cancellation, real Bambu evidence, or printing. Current Resin2FDM still opens classification review on every model.

## One exact setup receipt (future, currently unfilled)

Keep two files with exactly these five keys: (1) expected from the independently trusted build record, and (2) observed from the actual bytes plus independently checked build provenance. `null` is an intentionally failing placeholder for unknown values.

```json
{
  "filename": "Iron-Foundry-Studio-Setup-x64.exe",
  "sha256": null,
  "size": null,
  "source_commit": "0ca0ce83969a5fec513e6c4484326aedb057f91e",
  "source_tree": "287cff5c84f47d89c98f9d2ce9b5527d34fd7277"
}
```

When available, use independently established 64-hex SHA-256, exact integer byte count, and proven source linkage; the EXE's metadata alone cannot establish the commit or tree. Keep Authenticode result, declared signer/certificate identity, timestamp policy when applicable, build/run and toolchain/lock hashes, distribution and full installed-payload hashes, approved Blender/Advanced versions/hashes, slicer version, VM snapshot/Windows/GPU/DPI, and observed exit/output evidence in a separate private ledger. No licensed bytes or private paths in public updates.

**Signing decision when qualification is authorized.** Prefer a trusted, valid Authenticode signature for a releasable candidate, matching the predeclared signer/certificate and verification policy, plus independent SHA-256 and provenance. This requires signing infrastructure; signed bytes are a distinct artifact and require exact receipt and testing. An explicitly authorized **unsigned VM-only qualification** is available if a signed artifact is not ready and policy permits. It can test behavior in isolation, but lacks publisher assurance and does not qualify any later signed distributable. Keep ordinary Windows protections on; if they block execution or policy prohibits unsigned, record the blocker and stop. Wrong signature, signer, hash, or size is **Fail**, insufficient provenance or missing authorization is **Unknown**. Neither allows launching.

## Synthetic replay dry-run

On the exact proposed source `0ca0ce8`, all six tests passed in a fresh disposable Linux-cloud checkout using only generated receipts and gate observations (`python -m unittest discover -s experimental/iron-foundry-studio/package -p 'test_windows*s*.py'`). This runs offline receipt checking and ordered rehearsal, not an interactive VM. It does not authenticate an artifact, start Setup, or qualify any Windows or print gate.

## Disposable Windows VM replay checklist (estimated)

See [the owner qualification plan](TOYBOX-FINAL-DECISION.md). For each step record actual result, scope, elapsed minutes, fixture hashes and a private evidence pointer; only mark Pass on the admitted exact artifact.

1. **10 min, admission and installation:** establish clean disposable interactive Windows x64, snapshot it, verify receipt and signing policy, and confirm isolated profile/shortcut/payload and uninstall scope. Do not replace a working installation.
2. **10 min, real Explorer:** from the same non-elevated session use a true Explorer drag for a folder, valid single model and mixed duplicate/malformed selection. Check target, counts and error, then cancel an active large import and retry; compare original hashes.
3. **30 min, file access and workspace:** prove denied child/readable sibling, revoked fresh read, same-name same-size replacement without losing the old saved layout, reference exclusion during export, and cold start/search/scroll/memory with recorded fixture size. Browser-injected drags are not Explorer evidence.
4. **25 min, licensed path and teardown:** start official conversion from Table; cancel during active worker, confirm process exit, no stale output or overwrite, then retry. In a separate isolated setup, confirm unsupported/missing provider refuses clearly without fallback. Open output as a Bambu project and verify A1 / 0.2 mm / 0.06 mm High Quality, authored supports present with automatic supports off. Reopen layout, uninstall the test copy, check retention and revert snapshot. Save As cancellation is a separate control, not true worker cancellation.
5. **30–45 min if records available, digital miniature evidence:** locate Combat Engineer’s warning on the exact raw slice and independently account for both Sniper Priest contact outliers using matched bytes and stable IDs. Do not turn on automatic support or change orientation to hide a warning. An actual physical print is a later, separate gate only after digital qualification and approval.

Eve can perform the authorized VM and digital steps if the environment and provider are available; no owner PC is assumed. The owner alone handles any separately cleared physical print and inspection. Stop dependent steps at first mismatch, out-of-scope write, failed cleanup or other non-pass, preserve minimal private evidence, revert only the disposable environment, and keep release HOLD. A rebuilt, signed, or byte-changed installer gets a fresh receipt and replay. No qualification sitting is scheduled by this packet.
