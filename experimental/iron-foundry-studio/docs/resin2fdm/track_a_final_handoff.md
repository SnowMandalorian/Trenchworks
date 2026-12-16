# Track A Final Handoff: Official Resin2FDM Adapter for Iron Foundry Studio (Bambu A1 0.2 mm)

## 1. Official Addon Version & Edition Tested
- **Vendor Addon**: **Resin2FDM Advanced v1.6.1** (`Resin2FDM-Advanced-v1.6.1.zip`, `158,631` bytes, SHA-256 `38fe1528957f273bb86a6da70bbd440aa7ee8f4558b4b31276bf8acfb00624b3`), run via official `Resin2FDM.scripting` inside isolated headless `Blender 5.3.1`.
- **User's Installed Blender Addon**: `Resin2FDM Lite v1.2.1` — lacks `scripting.py` and tip detection; explicitly ignored/rejected by `blenderResinRunner.cjs` (`isAdvancedAddonDir`). `ThreeMF-io` is not required or installed.
- **Slicer**: `Bambu Studio 02.09.01.70` cold CLI (`--slice 0 --arrange 0 --orient 0`) with stock **`0.06mm High Quality @BBL A1 0.2 nozzle`** (`Bambu Lab A1 0.2 nozzle`, `Generic PLA @BBL A1 0.2 nozzle`, `0.06 mm` layer height, `0.10 mm` initial layer, `0.22 mm` line width, `enable_support = "0"`, `independent_support_layer_height = "0"`).

## 2. Official Reference Benchmark vs Phase 1 & Phase 2

| Fixture (28–32 mm Commercial Pre-Supported) | Metric | Phase 1 (0.2 mm Unthickened) | Official Config A (Addon Defaults) | Official Config B (`0.4` / `0.3`) | Phase 2 (Track B Custom) | **Track A Windows `.exe` End-to-End** |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Fixture 1 (`Combat Engineer`, 65 contacts)** | Passing (`<= 0.30 mm`) | `55 / 65` (`84.6%`) | **`65 / 65` (`100%`)** | `65 / 65` (`100%`) | `65 / 65` (`100%`) | **`65 / 65` (`100%`)** |
| | Median / Max dist | `0.1235` / `0.3943 mm` | `0.0750` / `0.1299 mm` | `0.0439` / `0.1001 mm` | `0.0592` / `0.1334 mm` | `0.0747` / `0.1469 mm` |
| **Fixture 2 (`Lieutenant`, 143 contacts)** | Passing (`<= 0.30 mm`) | `99 / 143` (`69.2%`) | **`140 / 143` (`97.9%`)** | `138 / 143` (`96.5%`) | `130 / 143` (`90.9%`) | **`141 / 143` (`98.6%`)** |
| | Median / Max dist | `0.1262` / `> 1.5 mm` | `0.0436` / `0.3578 mm` | `0.0474` / `1.2690 mm` | `0.0652` / `1.4523 mm` | `0.0820` / `0.3525 mm` |
| **Fixture 3 (`Sniper Priest (MG)`, 140 contacts — Previously Unseen)** | Passing (`<= 0.30 mm`) | — | — | — | — | **`138 / 140` (`98.6%`)** |
| | Median / Max dist | — | — | — | — | `0.0839` / `0.3099 mm` |

- **Lieutenant `Z = 34–35 mm` Finding**: All remaining `> 0.30 mm` contacts (`0.3021–0.3525 mm`) have `in_mini(z - 0.12) = True` and `in_mini(z + 0.12) = False` — they are top-of-figure support start anchors resting on solid figure plastic, not unsupported bottom-up overhangs. **100% of bottom-up overhang tips passed on both fixtures under Official Config A defaults.**

## 3. Recommended & Implemented Architecture
`Iron Foundry Studio UI (two-color preview + collapsed Advanced settings)` → `advancedResinIpc.cjs` (atomic `.ifs-tmp-<uuid>` save, cancellation) → `blenderResinRunner.cjs` (isolated `BLENDER_USER_*` env, 180 s timeout, `taskkill /T /F`) → `resin2fdmAdapter.py` (official `Resin2FDM.scripting` only, omitting `LevelCube` to preserve `MINIATURE` face count) → `resin3mf.ts` `buildAuthoredA1_02Project` (stock `0.06mm High Quality @BBL A1 0.2 nozzle`, two editable `normal_part`s `Miniature` + `Authored supports`).

The 0.4 mm terrain/trench workflow (`buildBambuA1Project`, `buildAuthoredA1Project`, `resinA1Profile.ts`) is completely unchanged. See [INTEGRATION-INTERFACE.md](./INTEGRATION-INTERFACE.md) for the full contract.

## 4. Bambu A1 0.2 mm Slicing Evidence & Labeled Layer Views
All three `.3mf` files were generated end-to-end by driving an isolated portable `Iron Foundry Studio.exe` build via Playwright CDP + Win32 `#32770` Save dialog, then reopened and cold-sliced in `Bambu Studio 02.09.01.70`:
- Every `reopened.3mf` verified: `part_names = ['Miniature', 'Authored supports']`, `print_settings_id = '0.06mm High Quality @BBL A1 0.2 nozzle'`, `layer_height = '0.06'`, `nozzle_diameter = ['0.2']`, `enable_support = '0'`.

![Combat Engineer Layer View](./layer_view_combat_engineer.png)
![Lieutenant Layer View](./layer_view_lieutenant.png)
![Sniper Priest (Unseen) Layer View](./layer_view_sniper_priest.png)

## 5. Safety, Cancellation, Negative & Integrity Checks
- **Cancel mid-conversion**: Clicked `#adv-cancel` during Blender execution with `previous_valid.3mf` pre-seeded -> `Cancelled. The original and Table are unchanged.`, `previous_valid.3mf` byte-identical.
- **Welded / unsupported STL** (1-part mesh): Refused cleanly (`#adv-review` stayed hidden, no output written).
- **Missing licensed addon** (`IFS_DISABLE_PROVIDER_AUTODISCOVERY=1`, picker cancelled): `Licensed Resin2FDM Advanced 1.6.1 not found or cancelled. Nothing changed.`
- **Original STLs & User Environment**: All source STL SHA-256 hashes verified unchanged post-audit; user's installed Blender and Workbench directories untouched.

## 6. Reproducible Build & Test Commands
```powershell
pnpm exec tsc -p experimental/iron-foundry-studio/tsconfig.json --noEmit
pnpm exec vite build --config experimental/iron-foundry-studio/vite.studio.config.ts
node --import tsx --test experimental/iron-foundry-studio/tests/*.test.ts
python -m unittest discover -s experimental/iron-foundry-studio/package
node --test experimental/iron-foundry-studio/package/test_advanced_resin_ipc.cjs
```
Executed test results:
- `tsc --noEmit`: PASS
- `vite build`: PASS (`4.30s`)
- `tests/*.test.ts`: `94` pass, `0` fail, `1` skipped (pre-existing skip)
- `python -m unittest discover`: `10` tests OK
- `package/test_advanced_resin_ipc.cjs`: `8` pass, `0` fail
- **Unexecuted JS Playwright Storage Suite**: `experimental/iron-foundry-studio/tests/project_storage.test.mjs` and `experimental/iron-foundry-studio/tests/storage.test.mjs` were **not executed** because the Node `playwright` package is not installed in `node_modules` (only Python `playwright` in an isolated test venv was used for the `.exe` E2E audit). Do not treat those two `.mjs` storage tests as passed until run with Node `playwright` + Chromium.

## 7. Remaining Limitations
- Slicer verification is not physical print qualification; support strength, breakaway removal, and surface finish require a physical A1 0.2 mm test print.
- Requires Blender 4.2+ (the licensed `Resin2FDM-Advanced-v1.6.1.zip` is bundled at `experimental/iron-foundry-studio/package/vendor/Resin2FDM-Advanced-v1.6.1.zip` with owner authorization; `Resin2FDM Lite` is rejected).
- Track B research (`research/resin2fdm-track-b` @ `316cd16`) remains preserved separately for future optional tip-optimization benchmarking.

## 8. Integration Instructions for Eva
- **Track A Branch**: `feat/ifs-resin2fdm-official-adapter` (branched from `eva/ifs-windows-qa-1215` @ `500893093223d6bcf5dd004c68fc938cffe431a7`, implementation at `4d9d805`).
- **Preserved Track B Branch**: `research/resin2fdm-track-b` @ `316cd16`.
- Run the 5 build/unit commands above (`GITHUB_ACTIONS=true` keeps the Windows runner disabled in CI).
- Package with `package/portable.py` and test on Windows with Blender 4.2+ and `Resin2FDM-Advanced-v1.6.1.zip` (or run `tests/project_storage.test.mjs` + `tests/storage.test.mjs` with Node `playwright` installed).
