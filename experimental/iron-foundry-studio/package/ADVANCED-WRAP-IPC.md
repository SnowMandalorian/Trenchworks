# Local support reinforcement & one-button 0.2 mm conversion

On Windows (`win32`) outside CI (`GITHUB_ACTIONS !== 'true'`), `main.cjs` wires
`windowsResinRunner.cjs` into `advancedResinIpc.cjs` to power the one-button
`ifs-advanced:convert` / `ifs-advanced:save` / `ifs-advanced:stage` workflow.
When no runner is provided (non-Windows or CI), the feature remains disabled.

## One-button Windows runner (`windowsResinRunner.cjs`) & validator (`verifyConvertedResin.cjs`)

- Discovers Blender 4.2+ and SHA-256-verified `Resin2FDM-Advanced-v1.6.1.zip`
  (respecting `IFS_DISABLE_PROVIDER_AUTODISCOVERY=1` for negative tests).
- Runs `resin2fdmWorker.py` in an isolated `BLENDER_USER_CONFIG` /
  `BLENDER_USER_SCRIPTS` / `BLENDER_USER_DATAFILES` temp directory with a 180 s
  timeout and `taskkill /PID ... /T /F` on abort.
- `verifyConvertedResin.cjs` checks exact `miniature.stl` bit-for-bit preservation
  against `source.stl`, rejects 1-part welded inputs, extra faces, or unthickened
  tips `< 0.34 mm`. It is a fast geometry/hash validator and does not replace
  Bambu Studio slicing (`0.06mm High Quality @BBL A1 0.2 nozzle`).
- `ifs-advanced:save` writes atomically via a `.ifs-tmp-<uuid>` sibling file
  and renames only after full flush, leaving any previous file untouched on
  cancel or error.

## Main/renderer boundary (legacy review protocol)

- Accept only the Studio window's top frame; read the original by exact SHA-256.
  A local immutable snapshot, token and proposed partition are retained only for
  review. Require 3–2,048 unique parts, at most 350,000 total input faces and
  complete preview coordinates, not a bounds approximation or sparse sample.
- A single gold/blue view shows the full scene. The owner can isolate eligible
  shafts and protect/restore them by tapping. The target is 1.2 or 1.3 mm, not
  a radial offset. Artist roles are immutable in this finite protocol: reporting
  a wrong color blocks export; arbitrary miniature reassignment is NOT solved.
  No operation is implied for the unselected tips, base or other shafts.
- Only a subset of the worker's eligible proposals may change. Validate the same
  source hash, miniature, protected vetoes, approved Z band and selected IDs.
  The worker must independently rederive its exact allowed scope and decline
  unsafe geometry. Unlike a full Wrap, an interior shaft band can be alongside
  the sculpt: Z bounds alone do not establish collision clearance.
- No Wrap or Brace command is available from the renderer. Earlier Wrap-only
  validation helpers remain for regression tests, not as a proof of reinforcement.
- On cancellation, closure or changed selection, discard the preview and abort
  the outstanding job. No edit is applied to the Table, scene undo stack or
  original. Undo conversion discards the checked copy, not files already saved.

## Gates still required

The future qualified Windows runner must have real process isolation, pinned
identity, offline controls, bounded execution, child cleanup and private staging.
The host expects run('inspect' or 'reinforce', folder, signal), and a *separate*
allowReinforceProof(receipt, confirmed, output, original, evidence) verifier.
The frozen evidence argument binds sourceSHA256, confirmedSHA256, receiptSHA256,
miniatureSHA256, supportsSHA256 and deltaSHA256 on raw bytes. These are inputs
for an independent semantic verifier, never a self-signed approval. Only literal
true for those exact inputs may pass. Reject absent/malformed receipts,
out-of-range measured sections, checksum changes, redirection and extra files.
A receipt is not independent proof. The main process checks for mutation after
verification. No Windows or independent verifier is provided here. A legacy
Wrap-only validator is not a substitute.

After verified acceptance the renderer packages the two parts in a cancellable
worker and rechecks its source/revision key before offering the 3MF. The one
compound instance has two separately editable parts, one shared initial 0.20 mm
layer, then 0.12 mm for both, two support wall loops at 50 mm/s, no generated
supports. The alternative paired ZIP retains the original frame. Neither is a
slice, toolpath inspection or print qualification.

## Isolated checks

Run node --test package/test_advanced_resin_ipc.cjs. Build the Studio with
vite.studio.config.ts, then run python package/advanced_resin_renderer_test.py
with CHROME set to a suitable local Chromium executable. This test installs a
synthetic bridge only in a disposable Playwright page, never in production.
It cannot qualify Windows, the native worker, the artist model or printing.
