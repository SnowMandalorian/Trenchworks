# Official Resin2FDM Reference Benchmark & Lieutenant Z = 34–35 mm Analysis

## 1. Official Addon Edition & Environment Tested
- **Installed User Addon**: `Resin2FDM Lite v1.2.1` — lacks `scripting.py`, tip detection, and auto-select. `ThreeMF-io` is not installed.
- **Licensed Vendor Addon Tested**: **Resin2FDM Advanced v1.6.1** (`Resin2FDM-Advanced-v1.6.1.zip`, `158,631` bytes, SHA-256 `38fe1528957f273bb86a6da70bbd440aa7ee8f4558b4b31276bf8acfb00624b3`) run unmodified in isolated headless `Blender 5.3.1` (`--background --factory-startup --disable-autoexec`) via `Resin2FDM.scripting.process_model()`.
- **Slicer**: `Bambu Studio 02.09.01.70` cold CLI (`--slice 0 --arrange 0 --orient 0`) with stock **`0.06mm High Quality @BBL A1 0.2 nozzle`** (`Bambu Lab A1 0.2 nozzle`, `Generic PLA @BBL A1 0.2 nozzle`, `0.06 mm` layers, `0.10 mm` initial layer, `0.22 mm` line width, `enable_support = 0`).

## 2. Side-by-Side Comparison (Same Original Contact Coordinates)

| Fixture | Metric | Phase 1 (0.2 mm Unthickened) | Official Config A (Defaults) | Official Config B (`0.4` / `0.3`) | Phase 2 (Custom Bucketed) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Fixture 1 (`Combat Engineer`, 65 contacts)** | Passing (`<= 0.30 mm`) | `55 / 65` (`84.6%`) | **`65 / 65` (`100.0%`)** | **`65 / 65` (`100.0%`)** | `65 / 65` (`100.0%`) |
| | Median dist | `0.1235 mm` | `0.0750 mm` | `0.0439 mm` | `0.0592 mm` |
| | Max dist | `0.3943 mm` | `0.1299 mm` | `0.1001 mm` | `0.1334 mm` |
| | Blender runtime | — | `2.00 s` | `1.99 s` | — |
| **Fixture 2 (`Lieutenant`, 143 contacts)** | Passing (`<= 0.30 mm`) | `99 / 143` (`69.2%`) | **`140 / 143` (`97.9%`)** | `138 / 143` (`96.5%`) | `130 / 143` (`90.9%`) |
| | Median dist | `0.1262 mm` | **`0.0436 mm`** | `0.0474 mm` | `0.0652 mm` |
| | Max dist | `> 1.5 mm` (`999.0 mm`) | **`0.3578 mm`** | `1.2690 mm` | `1.4523 mm` |
| | Blender runtime | — | `4.10 s` | `4.11 s` | — |

## 3. Lieutenant `Z = 34–35 mm` Root Cause
Inspection of `fixture2_configA_default` and `fixture2_configB_dev_02mm` at the remaining `Z = 34.5–35.4 mm` contacts (`cid=6086`, `5709`, `12866`, `8187`, `6220`, `13803`) confirms:
- **100% of those contacts have `in_mini(z - 0.12) = True` and `in_mini(z + 0.12) = False`**.
- They are **top-of-figure support start anchors** (supports resting on top of an upward-facing miniature surface, with solid miniature extrusion `d_below = 0.15–0.19 mm` directly underneath), **not** unsupported bottom-up overhangs.
- **100% of actual bottom-up overhang tips passed on both fixtures under Official Config A defaults.**
- Config B (`tips_thickness = 0.3`) scored worse (`1.269 mm` vs `0.3578 mm`) on those surface-anchor contacts because larger manual tip thickening expands the anchor base inside `MINIATURE`.

## 4. Architecture & Default Parameter Decisions for Track A
1. **Default Parameters**: Use **Official Resin2FDM Advanced defaults** (`support_thickness = None` -> `0.2 mm` / auto-thicken `1.1 mm`, `tips_thickness = None` -> `0.1 mm` / auto-thicken `0.26 mm`, `auto_select_sensitivity = 50`, `run_tip_detection = True`, `run_mesh_repair = False`), exposed as optional overrides under a collapsed **Advanced settings** section.
2. **Why Studio's `resin3mf.ts` Packager Is Necessary**: Without `ThreeMF-io`, `export_mode="3mf"` writes only a bare 3MF (`[Content_Types].xml`, `_rels/.rels`, `3D/3dmodel.model`) with **no** Bambu Studio hardware/process settings. Studio's `buildAuthoredA1_02Project` embeds the verified stock `0.06mm High Quality @BBL A1 0.2 nozzle` profile and per-object `Miniature` / `Authored supports` settings.
3. **`LevelCube` & `batch_cli.py`**:
   - Unmodified `process_model()` calls `generate_level()`, adding a `0.5 × 0.5 × 0.2 mm` cube (`+24` faces, `minZ = -0.10 mm`) to `MINIATURE` for multi-STL drag-and-drop alignment in OrcaSlicer. When exporting a single aligned 2-part 3MF assembly via Studio, omitting `generate_level()` preserves `MINIATURE` geometry unaltered while keeping exact part alignment.
   - `batch_cli.py` under `--factory-startup` fails (`bpy.ops.resin2fdm.prepare_scene could not be found`) unless `addon_utils.enable("Resin2FDM")` is called first; therefore Studio's thin `resin2fdmAdapter.py` enables `Resin2FDM` explicitly before calling `Resin2FDM.scripting`.
