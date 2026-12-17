# Operation Toybox: ship decision

**HOLD.** This sprint was cloud-only. No installer was built, retrieved, installed or delivered. The frozen branch and PR #74 were not changed. No physical print was attempted or cleared.

## What we can say

- **Workshop regression: Pass, synthetic Chromium 143.** On the integrated source derived from `eefbfa9`, the production renderer imported and placed test models, reopened the saved scene, and browsed 3,003 indexed rows with 24 live cards. This run reached the Shelf in 429 ms and located a search match in 58 ms. Source checksums were identical, a reference was excluded from the terrain export, and no renderer errors were recorded. TypeScript, Vite and 122 unit tests passed (one optional fixture test skipped). These are run measurements, not native Windows or collection-wide import performance.
- **Category edits: Pass, synthetic Chromium.** An explicit single-item Apply matches bytes already on the Shelf. The category and a rolling audit of up to 16 changes survive reload in the same app profile; Undo is available after reload. Reject, abstain or confirming alone cannot change the Shelf. Saving tags does not make a suggested category manual, and an actual manual edit wins. No STL files, exported projects, cloud, or bulk operations change. Concurrent writes across windows and native Windows persistence are not qualified.
- **Scan-first: Pass within limits, synthetic only.** The Linux folder adapter listed 9,400 model records from 11,004 mixed fixtures without reading model bytes. In the Discover scan test, the cloud renderer read geometry only for an explicit preview request. The 12,004-file stress case stopped at 10,000 model records and reported partial coverage; we cannot claim complete coverage for a real root above that cap. [Reproduction and proposed sample](TOYBOX-LARGE-SCAN.md).
- **Adapter ancestry: Pass.** The exact head of PR #74 is already in both the frozen and readiness histories. There is no need to transplant it or merge that PR just to integrate Toybox. The official workflow still opens a review for every model, so the requested review-only-when-needed experience is not complete. [Read-only audit](TOYBOX-PR74-REVIEW.md).
- **Qualification plan: Ready to review, not executed.** The [Windows run sheet](TOYBOX-OWNER-QUALIFICATION.md) gives actions, evidence, timeboxes, and stop conditions. The separate [decision ledger](TOYBOX-RELEASE-LEDGER.md) distinguishes synthetic evidence from the unresolved native and physical gates.

## What remains open

1. **Exact installer:** Name and independently pin a single release candidate. In a disposable interactive Windows profile, test real Explorer drops, installation and removal, and the licensed configuration including active-worker cancellation, cleanup and retry. Prior extracted-app conversion and Save As cancellation are not proof of these behaviors.
2. **Miniature evidence:** Locate Combat Engineer's reproducible floating-region warning and remeasure Sniper Priest's two contact outliers against the original audit. Keep automatic support off for the comparison. A physical print is a separate gate after digital clearance; neither miniature is cleared.
3. **Real collection behavior:** Synthetic inputs can verify bounds and read-only inventory behavior, not classification accuracy or scale on a particular collection. Any real run needs explicitly approved folder scope and a small reviewable taxonomy sample.

**Single next step when release qualification resumes:** select one exact candidate for the disposable Windows test. An interactive Windows test does not require using the owner's PC if a suitable isolated VM and approved local provider are available. No test, access or print is authorized by this document.
