# Operation Toybox

## Product direction

One workshop: the **Shelf** is a collection, the **Table** is your arrangement,
and the **Tray** turns selected original geometry into manufacturing outputs.
The Shelf is a fast visual inventory, not a file manager. Do not rename or
move original assets. The permanent Scale References tray is independent of
imported terrain. Presentation hides editing chrome without changing the layout.

Useful precedents: [Blender Asset Browser](https://docs.blender.org/manual/en/3.6/editors/asset_browser.html)
(review assets without leaving the scene),
[Unreal Content Browser](https://dev.epicgames.com/documentation/en-us/unreal-engine/content-browser-interface-in-unreal-engine)
(favorites, discovery, thumbnail density),
[Windows list and grid](https://learn.microsoft.com/windows/apps/develop/ui/controls/listview-and-gridview)
(two views, one selection), and [W3C keyboard grid guidance](https://www.w3.org/WAI/ARIA/apg/patterns/grid/)
(roving focus, ranges, discoverable commands). Use one orbitable inspector, not one
WebGL viewer per card. A small warm-lit image invites discovery; its caption must
still show size because camera framing is not a common scale.

## Source, index and safe placement

* The baseline is the delivered Studio 0.2.1 source at `32431e5`. The original
  STL Blob is accepted and fingerprinted by the existing full-mesh importer.
  A dropped OS file/directory grant is traversed with bounded pages, then one
  model is inspected at a time. The preload returns a path for a granted File
  only; there is no privileged path-based read. A table drop places up to eight
  accepted distinct files; all other accepted files are still in the Shelf.
  Cancel leaves previously committed imports intact. A mixed failure does not
  place only part of an intended table drop.
* The metadata index is a thin projection in the existing IndexedDB database.
  Cold Shelf rows carry no position buffer. The bounded preview worker and
  thumbnail cache are reused; the view mounts only visible rows plus overscan.
  Full original bytes are never replaced with rendered preview geometry.
  See [Shelf storage](TOYBOX-SHELF-STORAGE.md).
* Classifications are local and suggestions can abstain. Confidence represents
  strength of evidence, not calibrated probability. The source hash controls
  exact deduplication; nearby shape, dimensions and folder/set matches are clues,
  not deduplication instructions. STL dimensions assume millimeters and an A1
  fit filter checks only nominal axis-aligned size, not printability. See
  [intelligence method and pilot](toybox-intelligence.md).
* References are original display proxies, not scans or licensed downloads.
  Their known synthetic IDs may be saved with a layout, but never have a source
  Blob or join/cut/repair/Resin2FDM route. Terrain contacts never use their display
  triangles. Locking, visibility and footprints are separate from manufacturing.
  The checked source table, kit variants, uncertainties and protrusion exclusions
  live in [referenceData.ts](../referenceData.ts). A base's official diameter is
  not an official assembled height. A proxy is not a fit guarantee for an
  unmeasured weapon, antenna, decorative pose or kit revision.

## Qualification

From the repository root after `pnpm install --frozen-lockfile`:

```sh
pnpm exec tsc -p experimental/iron-foundry-studio/tsconfig.json
node --import tsx --test experimental/iron-foundry-studio/tests/*.test.ts
pnpm exec vite build --config experimental/iron-foundry-studio/vite.studio.config.ts
```

Run the browser workflow scripts in `tests/` against the built entry point
with Playwright and Chromium. Browser file drops use actual fixture files via
CDP, not Windows Explorer. Synthetic 3,000-row performance probes exercise
the real browsing UI but do not predict timing on a dense artist collection or
the owner's hardware. Keep representative screenshots and measurements as QA
evidence, not as a claim of native or physical acceptance.

Release gate: install the exact unsigned setup in a clean Windows profile on
an authorized test host, not over an existing copy. Drag one file and a nested
folder **from Explorer** into Shelf and Table. Verify the status bar, cancel and
retry, SHA-256 of source files, first-seen ordering, thumbnails, inspector,
manual corrections, restore of a named layout with references, ordinary
Join/Cut/Repair, and exported and reopened STL in Bambu Studio. Verify that
exporting terrain next to movable/locked references gives the same output as
exporting it without references. Repeat the consolidated native Resin2FDM path
on the A1 0.2 mm profile using privately authorized fixtures, check the embedded
0.06 mm process, and keep the 0.4 mm terrain workflow separate. Uninstall on the
disposable system and check profile preservation. Record setup hash and evidence.
No public installer, private vendor upload, real source models, or intermediates.
Do not label the candidate qualified on a browser-only or ordinary synthetic run.
