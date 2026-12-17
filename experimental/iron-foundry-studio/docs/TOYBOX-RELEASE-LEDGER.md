# Toybox release decision ledger

**Decision: HOLD.** Source qualification target for this ledger: [`41e33f8`](https://github.com/SnowMandalorian/Trenchworks/commit/41e33f8d0656f827c4283384c4fcf58d90ea734f), not frozen `6e219fc` or [PR #74](https://github.com/SnowMandalorian/Trenchworks/pull/74). Neither an installer nor print approval exists for this target. “Unknown” means not established for the target; a synthetic Pass cannot upgrade a native gate.

| Gate | Status | Evidence or exact next input |
| --- | --- | --- |
| Source/browser regression | Pass, synthetic | [4:40 evidence](https://github.com/SnowMandalorian/Trenchworks/issues/65#issuecomment-7821366487): TypeScript/build, 119 tests with one skipped, three Chromium workflows. |
| Shelf suggestion and preview | Pass, synthetic | Same checkpoint: 320 fixture rows, bounded storage, zero model reads on cached hit, stale refusal, corruption fallback, clear; local filename rules only. |
| Large saved-layout shading | Pass, browser, on earlier `81bff56` | [3:40 evidence](https://github.com/SnowMandalorian/Trenchworks/issues/65#issuecomment-7819631214): 16 pieces / eight source files, decoded pixels matched, zero original reads. Rerun when renderer or cache contracts change. |
| Real-library tagging, visual classifier, owner-hardware performance | Unknown | No real collection or owner hardware tested; filename hints are not visual classification or verified fit. |
| Installer receipt comparison and ordered rehearsal | Pass, synthetic only | [Receipt proof](https://github.com/SnowMandalorian/Trenchworks/issues/65#issuecomment-7821366487); `package/test_windows_sitting_rehearsal.py` rehearses first-stop behavior below. |
| 0. Exact installer admission and isolated installation | Unknown | No trusted receipt for this package: obtain exact filename, size, SHA-256, source commit/tree and signing status before approving an isolated VM snapshot. |
| 1. Real Explorer drops | Unknown | Authorized interactive Windows, actual non-elevated Explorer, synthetic file/multi/folder drop into Shelf/Table and original-byte checks. |
| 2. Denied/revoked source | Unknown, native | Disposable NTFS ACL/readable sibling and persisted revocation; separately verified Linux synthetic checks do not qualify this. |
| 3. Same-name source replacement and reopened project pinning | Unknown, native | Same name and length, different bytes; real Windows must preserve pinned prior export. |
| 4. Cold launches and browsing timings | Unknown, native | Exact environment and timing sample set from [Windows sitting](TOYBOX-WINDOWS-SITTING.md); synthetic times are not Windows timing. |
| 5. Cancel real Advanced worker | Unknown | Observe active worker abort, no output overwrite, retry; Save As Escape is not worker cancel. |
| 6. Missing/incompatible provider and restoration | Unknown | Isolated approved Advanced provider baseline then refusal without it; no fallback or overwrite. |
| 7. Relaunch and uninstall | Unknown | Exact package in isolated Windows; verify scratch profile retention/isolation and revert snapshot. |
| Official conversion via extracted frozen app | Pass, narrow historical only | [Native checkpoint](https://github.com/SnowMandalorian/Trenchworks/issues/65#issuecomment-7816694594): Advanced 1.6.1 conversion + Save As cancel, A1 0.2 mm / 0.06 mm HQ, authored supports, auto support off. Not exact installer or release target. |
| Combat Engineer, slicer warning | Fail, warning reproduced; cause Unknown | Prior/new 3MF byte match [frozen evidence](https://github.com/SnowMandalorian/Trenchworks/issues/65#issuecomment-7816694594), not causal isolation. Need Bambu `result.json`, `plate_1.gcode` and effective settings from matched runs. |
| Sniper Priest, contacts and physical qualification | Unknown | Exact source/export fingerprints, 140 matching contact IDs and audit receipt/script needed. Neither model is cleared to print; no physical print result. |

## Rehearsal

Run `python package/test_windows_sitting_rehearsal.py` from the Studio directory. The offline runner accepts synthetic JSON only, checks the two receipt objects and packet first, then gate 0–7 observations in order. It stops on the first mismatch, missing row or non-pass observation. It does not inspect installer bytes, authenticate the receipts, touch Windows, execute a gate, or authorize launch. See the [full Windows steps and rollback actions](TOYBOX-WINDOWS-SITTING.md).

**Release order:** authorize isolated Windows and obtain trusted exact-package identity; execute gates 0–7 and save native evidence; obtain matching raw miniature records, locate the warning, and independently assess a later authorized physical print. Continue to hold if evidence is missing or fails. Do not change slicer settings merely to suppress a warning.
