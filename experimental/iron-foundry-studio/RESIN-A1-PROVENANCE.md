# Stock Bambu Lab A1 profile data and verification

`resin3mf.ts` writes an unsliced 3MF project with an already validated,
grounded FDM body. It preserves facet coordinates, orientation and scale,
places the model at XY plate center, and omits G-code toolpaths, thumbnails,
source file paths, device/account IDs and machine telemetry. The printer and
preset strings identify settings, not a physical printer. No slicer program,
plugins, proprietary files, or preset download ships with the application.

## Current authored-support exporter (0.2 mm miniature workflow)

`resinA1Profile02.ts` and `buildAuthoredA1_02Project` package the miniature and
its converted supports as two editable normal parts in a single printable
assembly using the stock Bambu Studio profile `0.06mm High Quality @BBL A1 0.2 nozzle`
(`GP118`, `0.06 mm` layer height, `0.10 mm` initial layer height, `0.22 mm` line
width) with `Bambu Lab A1 0.2 nozzle` (`GM029`) and `Generic PLA @BBL A1 0.2 nozzle`
(`GFSL99_05`), `support_enable = 0`, and `independent_support_layer_height = 0`
(triangle limit `2,000,000`). The 0.4 mm `buildBambuA1Project` and
`buildAuthoredA1Project` paths remain unchanged for terrain/trenches.

## Historical 0.4 mm authored-support exporter (not enabled for consumer use)

The current control keeps the miniature and authored supports as two editable
normal parts in a single printable assembly. The 0.20 mm Standard preset
name identifies the starting profile. The authored export overrides layer
height to 0.12 mm (first layer 0.20 mm), disables automatic supports and
disables independent support layer height. Dormant tree parameters do not
request support generation. The support part has two walls and inner and
outer wall speeds of 50 mm/s. All part coordinates share one translation.
The checks below use a synthetic stand and cap, not a converted miniature.

## Base profile provenance and historical auto-tree process

`resinA1Profile.ts` contains the separately identifiable configuration data
derived from [Bambu Studio v02.09.02.65](https://github.com/bambulab/BambuStudio/tree/v02.09.02.65/resources/profiles/BBL),
using its A1 0.4 mm (`GM030`), Generic PLA (`GFSL99_04`) and 0.20 mm Standard
(`GP079`) system profiles and their declared parents and includes. The pinned
upstream license is reproduced in [BAMBU-PROFILE-LICENSE.txt](public/BAMBU-PROFILE-LICENSE.txt);
this data is distributed under AGPL-3.0-only. The notice applies to the derived
profile data, not code written independently to serialize the 3MF container.
Source/recipe: the tagged profile source above and
[`package/verify_resin_a1.py`](package/verify_resin_a1.py).

The profile preserves upstream machine start/end/pause, layer change,
material change, time lapse and filament start/end templates verbatim. They
are configuration templates, not executed by Iron Foundry Studio. Bambu's
own slicer resolves them only when you slice. The historical control’s four process overrides
are enabling support, choosing automatic tree support, choosing the
organic tree style, and building from the plate only. Textured PEI is
selected explicitly; stock A1 Generic PLA temperatures and fan settings
are not overridden. No profile/device credentials or absolute user paths
are present. Keep the bundled notice with the profile and make the profile
source and generator available alongside any app distribution carrying it.

## Operator limits

For an A1 with the 0.4 mm nozzle and Textured PEI plate, generic PLA defaults
are 220 °C nozzle, 65 °C plate, and 60–80% part fan under stock cooling rules.
Confirm actual hardware and filament, slice and review supports and placement
before printing. Historical automatic supports may still need editing, particularly
above other model surfaces or for small details. XY centering does not
prove room for generated support or brim on a near-full plate. The project is
not a print job and does not connect to the printer. Version/OS coverage and
physical strength are not implied by the CLI gate.

## Reproduce

From repo root with existing pinned JS dependencies installed, download the
[official Ubuntu 24.04 AppImage](https://github.com/bambulab/BambuStudio/releases/download/v02.09.02.65/BambuStudio_ubuntu24.04-v02.09.02.65-20261208142859.AppImage)
to a disposable test folder. Verify SHA-256
`7a94fed5e851157dd6ec18877a7657dd6d6407284c592736d3144555ed5bc04c`
before extracting with `--appimage-extract`. Run:

```sh
node --import tsx --test experimental/iron-foundry-studio/tests/resin3mf.test.ts
python3 experimental/iron-foundry-studio/package/verify_resin_a1.py /path/to/squashfs-root/AppRun
# Historical control only, not evidence for the current workflow:
python3 experimental/iron-foundry-studio/package/verify_resin_a1.py \
  /path/to/squashfs-root/AppRun \
  --legacy-control --stock-profiles /path/to/squashfs-root/resources/profiles/BBL
```

The default control cold-slices one generated project without external
settings or auto-arrangement. It compares both named parts' oriented plate-space
triangles after native re-export, process settings and all 99 wall layers,
including sample extrusion extents through the stand and cap. The pinned Linux
CLI retained 24 faces with no generated supports or floating feature markers.
Unsliced project SHA-256:
`17c45cdc49c32a3dd2f8ad5a6736692a05c66e61fa792f6f4afe3c6d1943172e`.
This is an exporter control, not Windows, real conversion or print evidence.

### Historical control only

The optional stock comparison reconstructs the official profile chain,
applies only the four overrides, passes the supplied full settings to
Bambu Studio, and checks every resulting setting against the embedded
config. The actual exporter test then starts slicing its own unsliced
project with **no** `--load-settings`, `--load-filaments`, or
`--curr-bed-type`, and with arrange/orient disabled. The project is the
only settings source. GitHub's Linux AppImage may issue a nonfatal headless
thumbnail warning, not a slicing error; the test still requires a success
report and real model/support/interface toolpaths.

Verified on official release v02.09.02.65, Ubuntu 24.04 AppImage
executed locally against a closed 32 × 14 × 24 mm overhang control:
28 body facets preserved; 86 native support and 3 native support interface
feature blocks; about 226.62 s of support and 17.03 s of interface.
Unsliced project SHA-256:
`5908de5903b222c35946e65849054b1a786c391304bea9ce20ec0869997fd0fa`.
This proves native automatic support regeneration using the embedded config
on that control, not support removal, manual support quality, Windows
opening, or a physical print.
