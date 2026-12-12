# Iron Unity desktop guide

Use **Update Trenchworks**, wait for the success message, then open **Trenchworks**. Close the old server window first after saving your work. Keep the new window open. Use [the desktop origin](http://127.0.0.1:4173/) in the same browser profile each time.

## Choose Workspaces in the header

| Workspace | What to do there | Portable save |
| --- | --- | --- |
| Tile editor | Design modular tiles and export fused or split STLs | Save project |
| Battlefield Designer | Arrange project copies on an 8 × 8 board, check digital seams and download sorted tiles | Save board |
| [Iron Foundry](IRON_FOUNDRY.md) | Inspect originals, extract shells, crop, transform, combine solids and validate exports | Back up all (.iron) |
| [Field Studio](FIELD_STUDIO.md) | Place shelf or library parts, repeat runs, make arrays and send sections to Foundry | Save .field |

Links marked ↗ open another tab to keep the current editor or board intact. Save before switching between Foundry and Field Studio. They share a local library and reload in the same tab. To edit one part, select its placement and choose **Cut or extract part**. Save a working copy, then use **Workspaces → Field Studio → My parts** and **Swap part**. A workshop section is a separate snapshot. Keep the original field.

## Bring older work to the desktop

Browser data belongs to a specific browser profile, host and port. Old instances on 4286, 4298 and 4306 remain independent. Use the old launcher and profile for each source. Keep old files and site data until you verify the copies.

1. Back up existing destination work first. On the old site, reopen each named scene and choose **Back up all** for each one. An .iron file includes the library and the active scene. For each field use **Save .field**. This includes only the meshes placed there. Export tile projects and boards with their own save controls.
2. In the desktop Foundry choose **Open .iron**, inspect the scene and **Save scene** under a distinct name. In Field Studio choose **Open** for each .field and **Save** with a distinct name. Opening a field changes its autosave. Opening an .iron inside Field Studio adds parts without loading a layout. Duplicate IDs retain the destination listing. Keep the source archive if its metadata differs.
3. Separately download every dense original from **Dense** in the old Field Studio. The Foundry viewer is session-only. Use **Open dense STL** in the new Field Studio for persistent copies. Compare displayed SHA-256 values against the source receipts. Neither archive includes dense originals.
4. Reload and reopen by name. Check part counts, placement and dimensions before retiring an old origin. A quota refusal requires free storage or a different destination. Clearing browser data removes local saves.

## Optional private collection

The production preview looks for a sibling directory named `Iron Foundry Library/Eva`. Alternatively set `TRENCHWORKS_SHELF` to that directory before starting preview. Restart after changing the catalog. The app works without it. The mount uses the trusted local shelf.json, its thumb and models directories, adjacent Warhammer/meshes and optional Trench network.field. Use **Shelf** or deselect all placements and choose **Open local trench example** after saving your layout. The collection remains outside the build. Requests require same-origin browser access on IPv4 loopback and known hashes for assets.

## Verification and limits

Run the frozen install, tests and build in the README. For the four-workspace check, set TRENCHWORKS_URL to the preview origin and run `node --import tsx tests/unity.browser.mjs` with Playwright Chromium (or PLAYWRIGHT_MODULE set to its entry URL). For local acceptance set UNITY_SHELF=1 and DENSE_FIXTURES as described in the Foundry guide. MIGRATION_URL optionally points to another isolated loopback preview. Tests use a fresh browser context. Generated Siege Lines fixtures are optional and belong to the separate asset delivery lane.

The five-million-facet limit applies to binary STL inspection. Previews can lose detail. Explicit reduced copies are unqualified children. Use the original for archival work. Existing ordinary intake, geometry and export limits still apply. Mesh tests cannot establish physical fit, print quality or magnet retention.

After Muse's research, revisit how to edit dense originals within a memory budget, measure feature loss and provenance, choose a Boolean backend and define connector and segmentation rules. No new dense editing or automatic conversion is enabled here.
