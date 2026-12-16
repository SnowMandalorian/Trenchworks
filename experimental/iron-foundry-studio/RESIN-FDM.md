# Resin to FDM: official Resin2FDM adapter (A1 0.2 mm)

On Windows with Blender 4.2+ and the owner's licensed **Resin2FDM Advanced**
(`Resin2FDM-Advanced-v1.6.1.zip` or installed Advanced addon), selecting an
unscaled pre-supported binary STL and clicking **Make resin model printable**
runs the official `Resin2FDM.scripting` pipeline in an isolated background
Blender process:

1. Splits loose parts and auto-detects the miniature vs supports (`select_miniature_parts`),
   displaying a two-color preview (Gold = Miniature, Blue = Supports) where parts
   can be tapped to correct classification if needed.
2. Runs official Resin2FDM support & tip thickening (using official addon defaults
   by default, with optional overrides under **Advanced settings**) without
   substituting a generic FDM support generator or altering the original STL.
3. Packages `Miniature` and `Authored supports` as two distinct editable parts
   in a single Bambu Studio 3MF using the stock `0.06mm High Quality @BBL A1 0.2 nozzle`
   (`0.06 mm` layer height) profile and saves atomically.

Slicer validation is not a physical print guarantee. Always slice and inspect
layers in Bambu Studio before printing. Ordinary 0.4 mm terrain editing and STL
export are separate and unchanged. See [A1 profile provenance](RESIN-A1-PROVENANCE.md)
and [Windows integration notes](package/ADVANCED-WRAP-IPC.md).

## Historical shell-removal control only (not the current interface)

Older builds offered the following workflow. It is no longer mounted.

1. Import the original STL and put the part on the Table.
2. Select it and open **Resin to FDM** in the Tray. **Inspect supports** checks the full-resolution STL, not its display proxy.
3. If inspection lists removable support shells, confirm each disposable shell and click **Prepare selected shells**. This route handles separate upright round posts under a flat model, not fused supports, complex rafts, branched supports, or several intertwined parts. A single closed mesh is not evidence that supports were removed.
4. For fused or uncertain input, choose the creator’s separate unsupported STL as the clean companion. Confirm that it is the right file and review both images. Studio verifies mesh integrity and fit, not that a user-supplied companion is the same sculpt.
5. Keep upright or choose a tilt for the copy. **Download A1 project** saves a native 3MF. Open it as a project in Bambu Studio. The project includes Bambu Lab A1 0.4 mm, 0.20 mm, Generic PLA, textured PEI, and automatic organic tree support settings. **Slice** computes fresh supports; Studio does not bake them into the sculpture or send anything to the printer. Review the support preview and confirm your actual filament and plate before printing.
6. **Save clean STL instead** produces the prepared mesh without any slicer settings.

Original STL bytes, Table layout, and saved scenes are never changed. Preparation uses the selected Table scale and turn, ignores scene position, supports a deliberate copy-only tilt, and seats the copy at Z=0. The A1 project centers the model on the plate. Each input must be a binary STL of at most 350,000 triangles. The separate-shell review handles up to 128 shells. Unsafe, very dense, open, interpenetrating, oversize, or ambiguous models may be refused rather than changed. Existing cut, repair, and Join rules are separate.

Thin details designed for resin may still be too fine for a 0.4 mm nozzle. Slicer validation is not a physical print guarantee. No artist STL is bundled. See [A1 profile provenance](RESIN-A1-PROVENANCE.md).
