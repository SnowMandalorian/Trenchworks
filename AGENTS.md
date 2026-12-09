# Trenchworks agent handoff

Phase 1 is the baseline on main. Codex is building Phase 2 on codex/phase-2. Eva can branch from main on eva/ui-polish and open an independent pull request against main. Use the branch diff and its test results to track implemented work. The shipped Phase 1 examples are reference prints.

## Ownership

- Codex owns the geometry, worker protocol, placement model, import validation, and required Phase 2 editor integration.
- Eva owns independent UI polish components in src/components/ and visual/interaction tests in tests/visual/. The existing app entry is src/app/App.tsx. Coordinate before integrating changes in that shared entry. An upload-only contributor can return self-contained modules and tests in these paths.
- Open one PR per lane. Include the commands run and any physical checks still pending. Review and merge individually.

## Physical contract

- Kit defaults are 120 × 120 mm, 58 mm inner width, 4 mm floor, 36 mm walls, and a 25 mm firing step, initially off. The enabled default step leaves 33 mm of clear floor.
- Every edge uses the same pair of Ø6.3 × 2.3 mm magnet pockets at ±45 mm and Z = 12 mm. Keep the 45° teardrop roof.
- Model and STL are Z-up millimeters. Three.js alone maps (x,y,z) to (x,z,-y).
- The outer 5 mm strip is flat. Phase 2 adds a 0.4 mm × 45° bottom perimeter chamfer. Above Z = 0.4 mm preserve the original mating face. Support-free downward faces have a 45° limit and solid floor thickness is at least 1.6 mm.
- Seed 55 at wear 1 on an exposed 4 mm floor is a required regression for fused and hybrid STL. Reserve 0.6 mm of depth for horizontal prop locators with 0.15 mm per-side clearance. Hybrid prop spacing is 4 mm.
- Run pnpm install --frozen-lockfile, pnpm test and pnpm build. Compare an exported Straight with duckboards to a rotated Corner without them, including both socket outlines. Physical magnet fit requires an actual print.
