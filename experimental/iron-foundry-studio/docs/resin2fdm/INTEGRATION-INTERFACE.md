# Integration Interface: Iron Foundry Studio ↔ Resin2FDM Advanced v1.6.1

## 1. Existing Blender Infrastructure Compatibility
- **Studio (`experimental/iron-foundry-studio`)**: Prior to this PR (`500893093223d6bcf5dd004c68fc938cffe431a7`), `package/main.cjs` mounted `advancedResinIpc.cjs` with `qualifiedWindowsRunner = null` (no live Blender process boundary existed in Studio).
- **Repo Blender Pattern (`experiments/iron-colossus/blender/run.py`)**: Iron Foundry's existing Blender integration runs a user-installed Blender executable with `--background --factory-startup --disable-autoexec --python-exit-code 7`, isolated `BLENDER_USER_CONFIG` / `BLENDER_USER_EXTENSIONS`, SHA-256 input verification, bounded timeout, and a structured `receipt.json`.
- **Reuse & Demonstrated Incompatibility Delta**: `package/blenderResinRunner.cjs` reuses the user's existing Blender 4.2+ installation (no redundant Blender installation is bundled or created) and mirrors `iron-colossus`'s isolated process boundary. The single demonstrated delta is that `iron-colossus` runs factory-empty with no addons, whereas official `Resin2FDM.scripting` (`batch_cli.py` / `process_model()`) fails under `--factory-startup` unless the owner's licensed Resin2FDM Advanced addon is staged into an isolated `BLENDER_USER_SCRIPTS/addons/Resin2FDM/` directory and explicitly enabled via `addon_utils.enable("Resin2FDM", default_set=False, persistent=False)`.

## 2. Dependency Discovery (`package/blenderResinRunner.cjs`)
- **Blender 4.2+ Discovery**: Checks `IFS_BLENDER`, `BLENDER`, `D:\blender.exe`, and `C:\Program Files\Blender Foundation\Blender *\blender.exe` (newest first).
- **Resin2FDM Advanced Discovery** (respecting `IFS_DISABLE_PROVIDER_AUTODISCOVERY=1` for negative tests):
  1. Saved provider config in `app.getPath('userData')/resin2fdm-provider.json`.
  2. `IFS_RESIN2FDM_ZIP` environment variable.
  3. Bundled licensed archive at `package/vendor/Resin2FDM-Advanced-v1.6.1.zip` (`SHA-256: 38fe1528957f273bb86a6da70bbd440aa7ee8f4558b4b31276bf8acfb00624b3`), also packaged into `resources/app/vendor/` by `portable.py`.
  4. Installed Advanced addon in `%APPDATA%\Blender Foundation\Blender\*\scripts\addons\Resin2FDM` or `extensions\user_default\Resin2FDM`.
  5. Fallback one-time file picker (`ifs-advanced:choose`) for `Resin2FDM-Advanced-*.zip`.
- **Lite Rejection**: `isAdvancedAddonDir()` requires both `scripting.py` and `operators/tip_detection_ops.py`, explicitly rejecting `Resin2FDM Lite`.

## 3. Worker Invocation, Progress & Cancellation
- **Staging**: Each job creates a private temp directory (`ifs-r2fdm-*`), verifies `source.stl` SHA-256, stages the addon into isolated `BLENDER_USER_CONFIG`, `BLENDER_USER_SCRIPTS`, `BLENDER_USER_EXTENSIONS`, and `BLENDER_USER_DATAFILES` (never modifying `%APPDATA%\Blender Foundation\`), and spawns Blender calling `package/resin2fdmAdapter.py --mode inspect|convert`.
- **Progress**: `resin2fdmAdapter.py` emits `[STAGE] ...` lines on stdout; `advancedResinIpc.cjs` forwards them via `ifs-advanced:stage` to `advancedResinPreload.cjs` (`onStage`), updating `#adv-status`.
- **Cancellation & Timeout**: `AbortController` in `advancedResinIpc.cjs` triggers `taskkill /PID <pid> /T /F` on Windows; a 180 s job timeout enforces bounded execution. Temp staging directories are always removed in `finally`.

## 4. Classification, Preview & Optional Overrides
- `inspect` runs `scripting.prepare_scene()`, `import_model()`, `split_model()`, rejects single-part welded meshes (`< 2` loose parts), and runs `select_miniature_parts(sensitivity=50)`.
- For large multi-part models (e.g., 510–629 parts), `resin2fdmAdapter.py` returns the top 24 largest parts + all miniature parts as individually tappable meshes and groups remaining tiny support fragments into `"supports-bulk"` (striding preview triangles above `90,000` total) so Three.js (`advancedResin3d.ts`) renders Gold = Miniature and Blue = Supports immediately.
- Optional **Advanced settings** (collapsed by default) allow overriding `supportThickness`, `tipsThickness`, `autoSelectSensitivity` (`50`), and `runMeshRepair` (`false`), defaulting to Official Config A defaults.

## 5. 3MF Generation & Failure Recovery
- `convert` runs `Resin2FDM.scripting` steps (`detect_and_assign_tips`, `assign_miniature`, optional `make_manifold(skip_support_repair=True)`, `thicken_supports` + `apply_thickness`, `thicken_tips` + `apply_tips_thickness`) and exports `MINIATURE` (omitting `LevelCube` to preserve original miniature geometry) and joined `BASE + SUPPORTS + SUPPORT_TIPS`.
- `advancedResinExport.worker.ts` calls `buildAuthoredA1_02Project` in `resin3mf.ts` using `resinA1Profile02.ts` (`0.06mm High Quality @BBL A1 0.2 nozzle`, `0.06 mm` layer height, `enable_support = "0"`, two `normal_part` objects `Miniature` and `Authored supports` with `wall_loops = 2`, `50 mm/s`). The 0.4 mm terrain paths (`buildBambuA1Project`, `buildAuthoredA1Project`) are untouched.
- `ifs-advanced:save` writes atomically via `.ifs-tmp-<uuid>.3mf` + `fs.rename`, leaving source STLs, Table state, and any previous valid `.3mf` unchanged on cancel or failure.

## 6. Licensing & Addon Version Compatibility
- **Verified**: `Resin2FDM Advanced v1.6.1` (`Blender 5.3.1`). `Resin2FDM Lite v1.2.1` is incompatible and rejected. `ThreeMF-io` is not required.
- **Licensing**: `package/vendor/Resin2FDM-Advanced-v1.6.1.zip` is committed with explicit owner authorization (licensed and paid for by the project owner). No private miniature STL/3MF fixtures, Electron binaries, or credentials are committed to the repository. Derived Bambu A1 profile data in `resinA1Profile02.ts` remains covered by `public/BAMBU-PROFILE-LICENSE.txt` (AGPL-3.0-only).
