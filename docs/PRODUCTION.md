# Trenchworks desktop • 13 December 2026

The installed Windows build opens Scenic Studio. It runs a loopback Python host with the compiled React interface in the default browser. The old desktop origin remains http://127.0.0.1:4173. Keep its server window open. An ordinary Vite preview has no native job service. Keep the same browser and profile for browser-stored projects. No browser database is copied.

## Build a piece

1. Open **Trenchworks** on the desktop. Pick an editable example, **Browse terrain**, or a binary STL. To start another scene, save the current layout and reload. The default collection filter shows sources with recorded permission for editing. **All local files** also includes inspection-only files. **Black Archive** searches records, including unavailable entries, across eight collections. A catalog download status may refer to an archive on another machine. Only matching STL hashes can be placed from the index.
2. Click a part, drag on the board, or enter XY, bottom Z, yaw and uniform scale and click **Apply**. Values use millimetres. Shift-click several items to group, turn or duplicate. **Fit board** includes tall models. A proxy can hide details. Check the actual STL before manufacturing.
3. **Save layout** downloads a linked JSON file. Reopening verifies local originals by SHA-256. Supply other STLs if prompted. Keep original and edited files plus receipts. Undo history is bounded. A layout carries placement and credits, never a licence override. This studio does not autosave.
4. For a checked edit select a single part. **Iron Foundry** applies the world transform, then a plane cut, box crop or Boolean against an STL in world coordinates. A positive cut keeps the side toward the normal. **Place edited copy** grounds a downloaded child. Save the receipt first. Grouped items need ungrouping for individual edits. Multiple disconnected cuts and elevated pieces need separate preparation. No repair or decimation runs on failure.
5. **Export assembly ZIP** groups by source, mirror and scale. Print variants omit scene translations and yaw. The assembly JSON records placements and copy counts. Centre each STL separately in the slicer. **Strict** requires the existing digital 45° check. **Allow supports** still requires one closed oriented shell, positive volume, finite coordinates, nonzero faces, Z-zero contact, 245 mm envelope and matching digest. It labels steep parts for support review. **Single STL review** explicitly permits a labelled unqualified download for further editing. It cannot produce an assembly ZIP.
6. Enable **Include split base** for a flat 4 mm display base, 80–490 mm wide by 60–245 mm deep. Each half is bed-local, with a centre pocket for a loose 20 × 8 × 1.8 mm key. The artwork rests separately on top. It is not cut through the seam. Dry-fit before gluing. Foundation inclusion does not calculate collisions, bearing surfaces or socket fit.
7. Inspect support access, model scale, adhesion, thin walls, clearance and layer preview. A successful slice does not prove a physical print. Never use review files as checked plates.

## Which editor

**Tile editor** keeps the 120 mm guided chassis, magnets, snap zones, save files and fused/hybrid manufacturing rules. **Battlefield Designer** checks adjacent modules and builds a sorted tile inventory. **Field Studio** retains .field, arrays, paths and portable ordinary parts. **Iron Foundry** retains .iron, ordinary meshes, extraction, CSG and qualified export. Dense inspectors can hand originals to the linked studio. Save before switching. Older ports and .field/.iron transfer steps are in [Iron Unity](IRON_UNITY.md). These formats are not interchangeable.

## Local collection contract for Eva and Muse

The Windows library is outside Git. Keep the original Eva and Warhammer directories together. The private production Library accepts a rights.json map keyed by lowercase STL digest, optional black-archive-free-download-list.csv, and Incoming/<collection>/shelf.json arrays. Restart the host after a trusted delivery. Each row needs hash, title, file, size in bytes, category, tags, dense, thumb and mm as three measured numbers. Provide creator, sourceUrl, parentHash for derivatives, licence, licence_source_url, licence_verified_at and licence_notes. Store models/<hash>.stl and optional thumb/<hash>.png beside the catalog. A repeated digest reuses the first source. Do not use ZIP or bundle hashes as STL identities. Keep private terms and notices with the files. Check deliveries with tools/licence_gate before mounting.

Unknown, unverified, ND and proprietary shelf entries are held from linked processing. An explicit permission checkbox covers off-catalog files supplied by the user. The shelf checks do not police old backups, outside software or every legacy manual import path. Reviewed inputs still need individual mesh checks. Previews and old generated samples confer no rights to share.

## Processing and recovery

- Browser workers scan binary STL up to 5 million faces and 256 MiB. A 96 MiB preview cache and instancing bound interactive geometry. A single original may still be large. Automatic relink is capped at 512 MiB. Assembly preparation reads the actual linked bytes, allows up to 600,000 faces per variant and 96 MiB of distinct output-sized inputs. It normalizes at most 0.00001 mm of bed roundoff. A single invalid part prevents the ZIP.
- WASM Manifold remains the tile, ordinary workshop and display-foundation kernel. Native Manifold runs the selected solid jobs with the 60 MiB combined upload, 2 GiB Windows job limit and 90 second deadline. Cancel terminates disposable work. Wait for cleanup before retry. No increase based on streamed inspection. See the [Windows study](IRON_COLOSSUS_PHASE_II.md).
- Blender is an offline rendering and diagnosis tool. Its importer can change facets. Neither renders nor display proxies authorize replacement of source geometry. Standalone working copies with repairs preserve the original, receipt and separate hash. Studio does not automatically repair imports.
- Use **Update Trenchworks**. A clean local production source, locked JS and pinned Python dependencies, tests, build, native checks and example hash verification precede a pointer switch. Upstream main must contain the installed integration before replacing it. A divergent main causes a local rebuild with an explicit notice. Close the earlier server after saving and restart. The previous build is retained. Rollback-Trenchworks.cmd in the launcher folder swaps the previous build back. Original launcher scripts are preserved separately. Keep backups of user files. No printer communication is part of this process.

## Reconciliation at main 4ad8b98

| PRs | Disposition |
| --- | --- |
| 43 | Open. Reused the corrected catalog labels, Orchard Skid and stock-tile downloads. Generated art stays local. No CI asset-push workflow. Twenty scenic originals failed strict checks, two corrected duckboards are candidates. Four full tiles are stock downloads only. |
| 44–47 | 44 and 47 merged. Both open heads 45 and 46 are ancestors of main. Keep the shared dense scanner, field renderer and legacy project paths. No replay of those branches. |
| 48, 50 | Merged. Use the bounded native worker and separate Blender renderer. No automatic fallback. |
| 49, 51–55 | Open research lanes captured in 56. Section and proxy work informed the shipped path. Fidelity, the disposable browser bench, independent QA and art studies remain evidence, not additional workspaces. |
| 56–59 | Merged synthesis, Cathedral adapter, linked-originals preview, and physical study. Earlier launcher did not serve native jobs. The new base uses the loose-key dimensions. Arbitrary scenic slicing and measured monument sockets remain outside the production UI. |
| 60, 61 | Merged recovery audit and licence auditor. The earlier counts describe a snapshot. The Windows host now uses the auditor for local derivative decisions. The later archive CSV contains a licence column. |
| Earlier open work | 13, 16, 19, 23, 27 and 29 overlap shipped diagnostics, scenery and generation. Avoid replay. 11 and 41 remain art experiments or blocked. 20, 26, 28, 30 and 31 are independent board customization, layout, navigation and performance deltas. No dependency on them or bulk merge. |

No remote PR status changes are implied. Prior guides describe the revisions they tested. Physical results and owner visual approval remain outstanding.


## Qualification record

Windows runtime revision 87de7ac, based on 4ad8b98. The frozen installation ran 70 tests with the local generated assets. A clean checkout skips two optional relief fixtures. Four guided tile outputs matched fa7c80f byte hashes. The separate proxy and adapter suites passed 14 checks, the licence suite passed 11 and the Windows worker suite passed three including timeout, cancellation, recovery and digest rejection. Chrome used a fresh profile with software WebGL. Desktop updates were built in separate directories. No hardware GPU or existing user profile was required.

| Project | Instances | Distinct scenic STL files | Additional files | Reopen / prepare ZIP, seconds |
| --- | ---: | ---: | ---: | ---: |
| Sunken Line | 9 | 6 | 0 | 0.95 / 2.92 |
| Reliquary | 8 | 5 | 0 | 2.47 / 12.11 |
| Switchyard | 18 | 9 | 0 | 0.97 / 2.41 |
| Pilgrim Crossing | 9 | 7 | 3 | 3.52 / 16.69 |

These are single local runs. All scenes were constructed in the application, saved, reloaded and exported. Private checked working copies included explicitly levelled, repaired and component-selected Terrain4Print meshes. Cleanup tolerances and parent digests travel with their credits. Some repairs discard details. Original shelf files remain untouched. The local Black Archive index contained 286 records. Only BA-272 had an exact mounted digest match at qualification. No bundle was counted as a placeable model.

Independent Trimesh readback of the 30 STLs verified one closed consistently oriented positive-volume component per file, bed origin, envelope and agreement with each assembly digest. The two 230 × 240 mm halves presented 943.620 mm² opposed seam area each. Bambu Studio produced toolpaths without reported warnings using the A1 0.4 mm nozzle, 0.20 mm Standard, PLA Basic and textured PEI. All 27 scenic outputs used conventional automatic supports and outer brim. The base pair and key used neither. Four separate native plane studies retained material above Z 8.125. Two produced multiple shells. All four were explicitly unqualified and excluded. The original Iron Frontier regression also loaded six modular tiles, checked seven seams and exported six inventory STLs. No physical tests, adhesion, support removal, rights clearance for redistribution or owner aesthetic approval are implied.
