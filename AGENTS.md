# AGENTS.md: Trenchworks Project Handoff and Engineering Spec

## 1. Project Overview

Read [the production guide](docs/PRODUCTION.md) for the current desktop workflow. Scenic Studio composes linked originals independently of the guided profile. Apply the module constants below to compatible tiles. Keep private meshes, acquisition data and derived exports outside Git.

### Guided tile editor
**Trenchworks** is a beginner-friendly, browser-based 3D modular wargaming trench terrain designer optimized for support-free FDM 3D printing on a **Bambu Lab A1** (`256 × 256 mm` bed, `0.4 mm` and `0.2 mm` nozzles) at 28mm–32mm tabletop scale.

Users select modular tile shapes, toggle structural features, snap props onto valid zones, and export watertight `.STL` files ready to slice without CAD experience.

### Tech Stack
- **Frontend:** React + TypeScript + Vite + Tailwind CSS
- **3D Viewport:** Three.js via `@react-three/fiber` and `@react-three/drei`
- **Geometry & Export:** `manifold-3d` (WebAssembly) running in a geometry worker for watertight CSG/Boolean unions and `.STL` export

---

## 2. Non-Negotiable Physical & Printability Constants
Do not alter these defaults in `src/geometry/profile.ts` without explicit user approval. Every tile shape must share these exact mating dimensions so any two exported tiles lock together flush.

| Constant / Parameter | Value | Notes |
| :--- | :--- | :--- |
| **Tile Footprint** | `120 × 120 mm` | Fits 4 tiles at once on a `256 × 256 mm` A1 build plate |
| **Base Floor Thickness** | `4.0 mm` | Must never be carved below `MIN_SOLID_FLOOR_MM = 1.6 mm` |
| **Trench Inner Width** | `58.0 mm` | Centered on open edges (`31.0 mm` berm shoulders on each side) |
| **Wall Height** | `36.0 mm` | Berm top sits at `Z = 40.0 mm` (`4 mm` floor + `36 mm` wall) |
| **Firing Step** | `12.0 mm H × 25.0 mm D` | **Off by default.** Leaves `33 mm` clear floor (fits 32 mm bases) |
| **Magnet Sockets** | `Ø 6.3 mm × 2.3 mm D` | `MAGNET_SOCKET_DIAMETER_MM = 6.3`; 2 per edge at `±45 mm`, `Z = 12 mm`, with `45°` teardrop roof |
| **Bottom Edge Chamfer** | `0.4 mm × 45°` | Permanent perimeter chamfer at `Z = 0` for PEI elephant's foot |
| **Edge Keep-Out Strip** | `5.0 mm` | Outer `5 mm` must remain dead flat (`0.0 mm` displacement); blend inward over `8 mm` (`5–13 mm`) |
| **Max Overhang Angle** | `≤ 45°` from vertical | Required for support-free FDM printing |
| **Hybrid Locator Recess** | `0.6 mm` depth | `HYBRID_LOCATOR_DEPTH_MM = 0.6`, `HYBRID_LOCATOR_CLEARANCE_MM = 0.15` XY per side |

### Nozzle Profiles (`NozzleSpecs`)
- **`0.4mm` (Base Tiles & Fast Print):** `minGrooveMm: 0.7`, `maxDisplacementMm: 2.2`, `plankGapMm: 0.8`, `corrugationAmplitudeMm: 1.0`, `corrugationPitchMm: 6.5`, `minPostWidthMm: 2.0`, `generalClearancePerSideMm: 0.15`.
- **`0.2mm` (High-Detail Props):** `minGrooveMm: 0.35`, `maxDisplacementMm: 2.2`, `plankGapMm: 0.4`, `corrugationAmplitudeMm: 0.7`, `corrugationPitchMm: 4.5`, `minPostWidthMm: 1.0`, `generalClearancePerSideMm: 0.10`.

---

## 3. Coordinate System & Export Rules
- **Geometry Worker (Slicer Space):** Strictly **Z-up**. Origin `(0, 0, 0)` is the center of the tile's underside (`X: [-60, +60]`, `Y: [-60, +60]`, `Z: [0, 40]`).
- **Three.js Viewport (Display Only):** Maps worker `(x, y, z)` → `(x, z, -y)`.
- **STL Export:** Write directly from the Z-up worker solid. Never apply display transforms to exported geometry.
- **Manifold Safety:** Every placed prop must embed slightly (`0.5–1.0 mm`) into its host surface (inward along the wall normal for wall-mounted props like ladders) to prevent coplanar face errors during CSG union.

---

## 4. Current Project Status

The current integrated build includes guided terrain, portable projects, diagnostic inspection, board assembly, ordinary mesh editing, dense previews and linked scene exports. See docs/PRODUCTION.md for shipped scope, source identity, support checks and remaining physical work. Earlier Phase 1 and 2 lane descriptions were historical.

## 5. Multi-Agent Collaboration Rules
Branch from the current integration base and check the installed release separately. Use the branch diff and its test results to track implemented work. The shipped Phase 1 examples are reference prints.

### Ownership

- Codex owns the geometry, worker protocol, placement model, import validation, and required Phase 2 editor integration.
- Eva owns independent UI polish components in src/components/ and visual/interaction tests in tests/visual/. The existing app entry is src/app/App.tsx. Coordinate before integrating changes in that shared entry. An upload-only contributor can return self-contained modules and tests in these paths.
- Open one PR per lane. Include the commands run and any physical checks still pending. Review and merge individually.

## 6. Regression and validation checklist

- Preserve the original mating face above `Z = 0.4 mm`.
- Keep seed `55` at wear `1` on an exposed `4 mm` floor as a required regression for both fused and hybrid STL export.
- Run `pnpm install --frozen-lockfile`, `pnpm test`, and `pnpm build`.
- Compare an exported Straight tile with duckboards against a rotated Corner tile without them, including both socket outlines.
- Verify actual magnet fit on a physical print. A mesh check does not establish fit.
