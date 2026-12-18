# Iron Foundry: source-only qualification pin 6c37392

**Source identity: Pass. Exact installer and Windows qualification: Unknown. Release: HOLD.** This source pin does not select an installer, authorize a build or launch, or clear a print.

- Preservation branch: `eva/ifs-toybox-guarded-fixture-1217`, fetched directly from GitHub.
- Exact commit: `6c37392931d8c52805ca152d118ca68cdafbb56a`.
- Exact tree: `bf37843af8f81f6104044f0dfde3a2e0a9f34ea3`.
- Direct parent: `0ca0ce83969a5fec513e6c4484326aedb057f91e` (previous source pin).

## [Source delta](https://github.com/SnowMandalorian/Trenchworks/compare/0ca0ce83969a5fec513e6c4484326aedb057f91e...6c37392931d8c52805ca152d118ca68cdafbb56a) by risk

- **Conversion panel:** production source contains a generated-fixture injection seam, not a production fast-path activation. The seam requires an explicitly supplied non-ambient bridge and proof callback on numeric loopback HTTP. Qualification should verify the ordinary installed panel remains review-first and no native IPC receives fixture proofs. Do not infer unchanged renderer bytes from default-behavior tests because panel source changed.
- **Folder scan:** explicit fixture pagination and revocation operate only on the generated capability. Normal mount does not opt in. Recheck the ordinary cap and incomplete reporting, as well as native access/revocation, on the exact Windows artifact. Generated compact-receipt recovery is not Windows restart evidence.
- **Evidence only:** the remaining changes update four docs and three test/probe files. No change to Setup recipe, preload, official adapter, or Blender runner in this direct delta.

## Future candidate receipt (installer not yet identified)

```json
{
  "filename": "Iron-Foundry-Studio-Setup-x64.exe",
  "sha256": null,
  "size": null,
  "source_commit": "6c37392931d8c52805ca152d118ca68cdafbb56a",
  "source_tree": "bf37843af8f81f6104044f0dfde3a2e0a9f34ea3"
}
```

The null fields intentionally fail admission. Only a separately authorized candidate with an independent expected receipt, observed exact bytes, verified build provenance and declared signing policy can proceed. Keep signing evidence separately; the setup file does not prove its Git tree. See the [existing admission and disposable Windows runbook](TOYBOX-PINNED-SOURCE.md) for process, using the revision above rather than any earlier source receipt.

## Rehearsal

Fresh managed-cloud checkout of the exact commit: **six offline generated tests passed** using `python -m unittest discover -s experimental/iron-foundry-studio/package -p 'test_windows*s*.py'`. This runs the receipt checker and ordered gate rehearsal only. No VM, real installer, native provider, actual desktop or print was accessed. The planned 75 minutes for isolated Windows and 30–45 minutes for digital evidence are estimates, not approval or scheduling. Actual Explorer and licensed cancellation are still unproved; Combat Engineer’s slicer warning and Sniper Priest’s two contact outliers remain open.
