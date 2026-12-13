# Trenchworks

Design print-scale scenery from artist STLs or build a modular trench kit. The Windows desktop launcher opens **Scenic Studio** on a local server. Start with an editable scene or **Browse terrain**. Use **Workspaces** for the guided tile editor, Battlefield Designer, Iron Foundry or Field Studio.

See [the production guide](docs/PRODUCTION.md) for the installed application, assembly export, private collection and integration decisions. See [Iron Unity](docs/IRON_UNITY.md) for legacy saves. All processing stays local. Private assets, examples and acquisition records are separate from the source checkout.

## Run from source

For linked native editing on Windows, use Start-Colossus.cmd with uv, Node and pnpm. This source preview uses port 4879 and a separate browser origin. The commands below run the browser-only development build.

Use Node.js 22.12+ or 24 and pnpm. From this directory run:

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open the local URL printed by Vite. For the production build, run `pnpm build` followed by `pnpm preview`. The 3D viewport requires WebGL 2. A local HTTP server serves the geometry worker and WASM binary.

## Design a tile

Choose a tile shape in the top bar. Click a library card, then a surface to place the part, or drag the card onto the tile. **Auto-place part** picks a free location. Select a placed prop in the viewport or inspector to rotate or delete it. The ladder automatically follows its supporting wall.

The inspector updates the tile immediately. Changing dimensions or shape removes props whose footprints no longer fit. Undo restores the previous layout. Rotate tile turns the model in 90° increments and carries through to export. Ctrl/Cmd+Z undoes an edit. Ctrl/Cmd+Shift+Z redoes it. Escape cancels placement.

Enable **Scale reference** to see a figure on a 32 mm base wherever enough room remains. The reference, grid, and placement guides are viewport-only. **Export STL** downloads the current tile in millimeters, flat side down. The current editing session is held in memory.

## Physical profile

| Setting | Default |
| --- | --- |
| Tile | 120 × 120 mm |
| Floor thickness | 4 mm |
| Clear trench width | 58 mm |
| Wall height above floor | 36 mm |
| Firing step | 25 mm deep × 12 mm high, initially off |
| Clear floor with default step enabled | 33 mm |
| Sockets for 6 × 2 mm magnets | Ø6.3 mm circular envelope, 2.3 mm deep, tangent 45° roof |
| Socket centers | ±45 mm along every edge, 12 mm above the underside |
| Decoration keep-out | 5 mm at outer edges |

Tune **MAGNET_SOCKET_DIAMETER_MM** in **src/geometry/profile.ts** after a test print. The nominal diameter clearance is 0.30 mm total, or 0.15 mm per side. Use matching tile size, trench width, and wall height across a kit. No Man’s Land has closed edges and shares the socket pattern. Actual magnet fit, first-layer expansion, and adhesion depend on the printer and material.

## Implementation

- **src/editor** owns edit history, placement, collision checks, and zone reconciliation.
- **src/geometry** constructs Z-up solids, cuts edge sockets, and writes binary STL. STL export checks downward-facing triangles, opposite edge winding, and single-shell connectivity after float32 serialization.
- **src/workers** initializes Manifold WASM once, releases intermediate solids, and caches the mesh for the current revision.
- **src/viewport** displays the worker mesh and prop previews with React Three Fiber and drei. The viewport transforms model coordinates to `(x, z, -y)`. Export uses the original Z-up data.
- **src/app** contains the React editor interface and Tailwind styling.

## Verification

Run `pnpm test` for the geometry and snap-zone suite. The acceptance test exports a Straight with duckboards and a quarter-turned Corner without duckboards. It compares the complete mating-face boundaries, including socket outlines, and checks the opening, floor, wall, and socket depth numerically. Print the two STL files in **examples/** at 100% scale for the physical fit test.
