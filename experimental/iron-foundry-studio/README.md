# Iron Foundry Studio

**Geometry review branch.** See [Terrain placement and validation](TERRAIN.md) for the new fit preview, groups, explicit local repair, Join checks, evidence and known limits. Use the consolidated release channel for Windows delivery.

This is a separate Shelf → Table → Tray desktop app. It does not replace the Trenchworks or Iron Foundry installation. The app retains the exact STL on disk in its own profile, renders a bounded preview, and reads source bytes only when requested by a geometry operation. It does not ship artist models.

## Windows x64

Use the verified setup archive if available: extract it, run **Iron-Foundry-Studio-Setup-x64.exe**, and open **Iron Foundry Studio** from Start. No earlier Workbench is required. **Support conversion is unavailable in this candidate.** See [Resin to FDM status](RESIN-FDM.md). The portable developer layout is below.

1. Extract the entire Windows ZIP to a new folder. Keep the directory together.
2. Open **Iron Foundry Studio.exe**. No install, Blender window, Node setup, or local web server is needed.
3. Choose **Import STL or collection**. This accepts STL files and the existing framed Iron Foundry `.iron.bin` collection; entries imported from a collection are checked against its SHA-256 manifest. Non-STL collection entries and the old application’s scene are not imported.
4. Find a thumbnail on **Shelf**, then drag it to **Table** or click **Place on Table**. Drag to move, orbit using empty space, or set position/turn/scale in **Tray**. Choose a neighbor in **Match with**. Try **Find a fit** or **Preview touch**. For a recessed edge, line up the parts and choose a direction for **Preview slide**. Review the move, then **Snap** or **Cancel**. See [placement and contact checks](TERRAIN.md). The selected piece can be mirrored, duplicated, or snapped to the 10 mm grid. When you drop a model on a visible upward-facing surface it rests on top; Alt-drag keeps the current height. Placement never joins the models. Orbit above or below the table, or use **Flip view** to switch sides without moving anything.
5. Pick **Cut here**, enter a height in world Z millimeters, choose the side, and click **Preview edit**. **Replace on Table** is explicit. Undo returns to the earlier placements. Original files remain on Shelf. **Make the bottom flat** keeps the geometry above the plane and moves the new base to Z = 0. **Join two pieces** requires actual solid overlap. **Fix face winding** addresses orientation. **Repair a copy** also handles duplicate and collapsed records and bounded local crossings.
6. **Download STL** is a screened working copy. The ordinary size/origin guard requires Z ≈ 0 and a bounding box of at most 256 mm per axis. Large binary STL cuts use separate **source coordinates**. A dense **Download working STL** saves those original coordinates without the Table placement or A1 fit gate. The preview explicitly identifies that path. Position it and confirm scale, orientation, supports, thickness and printability in your slicer. No runtime on Windows, slicer or physical print check is implied by this ZIP.

This is an unsigned experimental application. If Windows policy blocks it, stop rather than bypassing the policy. Autosave keeps the last scene and favorites in the standalone profile; Undo/Redo is for the current session. The preview is not a substitute for backing up source files. Only one active scene is supported.

## Bounds and evidence

- Binary STL intake/preview: up to 5M facets (256 MiB admission). Preview cap 120,000 sampled triangles. The original bytes are not rebuilt, downsampled or implicitly repaired. Very complex previews can look sparser than the original.
- Browser/WASM solid stage: up to 1,100,000 combined input/output facets, subject to topology and memory/runtime limits. A file that imports is not thereby editable as a solid. Above that tier, a separate pinned browser worker supports a full-resolution Z cut or Z-interval crop on one binary source. Dense union, unrestricted repair, world-frame transforms on dense exports, and a general-purpose dense solid backend are not included.
- Cut and crop require a single closed shell. Join and single export can handle fully enclosed inward cavities after the embedding and nesting checks. Re-read output validates finite geometry, positive volume, closed oriented edges, connected vertex fans/shell, and oriented caps. For cut/crop/flatten, every original triangle strictly inside the retained interval must survive exactly in the expected Float32 world pose. Triangles crossing a cut plane are not protected by that particular check. Raw STL attributes, every possible seam and physical printability remain outside these checks.
- Dense edits admit one outward input shell (inward cavities require separate containment checks) and one outward output shell. The pinned cutter copies untouched source facet records verbatim, audits its result, and checks source/output digests. See [source and limitations](dense-kernel/SOURCE.md). The real 4.69M-triangle crate was cut below source Z=18 to 3,276,222 triangles; the output matched the earlier independent reference byte for byte. It still needs grounding before printing.
- Results produced for one selection/scene revision are dismissed when the selection, active tool parameters, or the scene changes. Cancellation terminates the active geometry worker. Failed jobs do not replace the model or generate a purported ready result.
- No network service is needed to launch or use the app. Source management, project state and geometry processing are local. The portable profile is separate from existing Trenchworks data.

## Build and reproduce

From the pinned Trenchworks root:

```sh
pnpm install --frozen-lockfile
pnpm exec tsc -p experimental/iron-foundry-studio/tsconfig.json
pnpm exec vite build --config experimental/iron-foundry-studio/vite.studio.config.ts
```

From this subdirectory, serve only `dist/` on localhost for browser qualification, not production:

```sh
python -m http.server 4281 --bind 127.0.0.1 --directory dist
python tests/workflow.py --chromium /path/to/chromium --out /tmp/ifs-workflow
```

Use the frozen official Electron runtime and packaging instructions in [package/README.md](package/README.md). No production source was changed. Node unit suites and browser workflows are separate from actual Windows checks.
