# Toybox: synthetic resumable inventory beyond 10,000 records

**Pass as a standalone Linux prototype; production integration, Electron UI, real libraries and Windows remain Unknown.** Read the existing limit context in `docs/TOYBOX-LARGE-SCAN.md` on base `411fab80f0ff39fc6ed797258e4f87792a11558b`. This spike changes no production code or default. The app's existing 10,000-model-per-root cap stays in place.

## Reproduce on an ordinary Linux user

Run `python experimental/iron-foundry-studio/tests/toybox_resumable_inventory_spike.py` from the repository root (Python standard library; script SHA-256 `4e8ae30dd47de555f5b8c756d80ec6190390fcc235a7c4ee27e9887f2a730307`). It takes no source path; it generates an isolated temporary tree and SQLite receipt, then cleans them up. Requires Linux-style descriptor-relative no-follow opens, process fork and a non-root account for the denial test. No network or other dependencies.

| Check | Observation |
| --- | --- |
| Scale and exact coverage | 27,000 generated files across 27 folders; 25,650 eligible model paths, 1,350 non-model files. Exact sorted path-set comparison proved 25,650 unique entries, not just matching counts. Model content was never opened/read; the index records relative name, size and modification time only. |
| Two interruptions and resume | Incomplete at 11,661 and 18,223 model records. At each point a child exited during a write transaction; reopening found the same committed model count, directory/validation state and incomplete marker. Resuming ended at the exact expected path set, with no loss or duplicates. |
| Time and memory | 37 bounded advances, up to 768 entry/validation units per commit. 125.1 ms scan, two fork recoveries and final exact-match assertion together; fixture generation and separate error controls excluded. Median advance 2.7 ms, max 3.6 ms. Peak process RSS 15.4 MiB (including fixture generation and assertions); receipt 1,966,080 bytes. Independent repeat: 118.8 ms on the staged copy, with the same count, recovery outcomes, and peak RSS. Neither run measures native Windows performance. |
| Incomplete states | A changed in-progress directory plus a link yielded two skips and never Complete. A POSIX mode-000 subtree produced a recorded PermissionError, readable siblings still progressed, and the receipt stayed incomplete. A missing root also stayed incomplete. Intentional non-model exclusions are not reported as missing STL coverage; link and ineligible-size STL exclusions do count against completion. |

## Design and limits

Each step opens the next directory through anchored, no-follow directory descriptors, sorts at most 32,768 names, and commits its cursor and model paths in one transaction. A known skip, read error, limit, changed directory or outstanding cursor keeps the output partial. A second bounded walk checks the directory identities/signatures before a successful stable-fixture receipt. A folder wider than the sort bound fails closed by construction; this branch was not exercised in the 27-folder fixture. The production replacement should use native resumable directory enumeration or bounded spool/sort for wide folders; never merely raise a silent row cap.

This is not an atomic snapshot or a guarantee about live, edited or Windows trees. Directory changes after a check can race; file payload and in-place changes do not require a directory mutation. Metadata only cannot prove exact duplicate bytes, geometry, thumbnail performance, cloud placeholder safety or fit. A production design must revalidate grant IDs/reparse points and stale per-file revisions using the existing native access layer, enforce cancellation and retention/disk limits, preserve partial/unknown status in UI, and validate an authorized versioned/snapshot or otherwise stable input generation before labeling it complete. No restart auto-approval, source movement or real library inspection occurred.
