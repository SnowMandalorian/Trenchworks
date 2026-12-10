# Orchard skid

Original 28–32 mm tabletop scenery: a pair of banded produce chests and a smaller return box on a low, clipped-corner skid. The packing bands and lid seams are part of the mesh. The supplied thumbnail is a neutral orthographic rendering of the actual STL, not concept art.

- Sample: `orchard-skid.stl`, **14 × 8.4 × 5.80125 mm**, Z up; 732 facets, one closed shell, 36,684 bytes. Signed geometric volume: 334.52 mm³ (not a filament estimate).
- In the tile editor, import the STL, select **berm top**, mounting face **−Z**, set **longest dimension to 14 mm**, then add and auto-place. No palette entry is installed by this sample.
- Fit is per tile and position. The **16 mm** left-stack variant is closed as a standalone mesh but the default Straight tile's auto-position failed the fused 45° check in the tested editor. Do not override that guard; use the tested 14 mm stock sample or another verified placement. No Windows, slicer or physical print validation.

With the project's existing locked dependencies, from the repository root:

```sh
node --import tsx examples/orchard-cargo/generate.ts
node examples/orchard-cargo/render.mjs
node --import tsx --test tests/orchardCargo.test.ts
```

`orchardStl(api, {width, stack})` accepts only widths 14, 16 and 18 mm with the return box on the left or right. The generation script uses the supplied left-stack 14 mm preset. The thumbnail renderer reads the generated STL.

Stock STL SHA-256: `4ab24904e8c4103e1cfca290fbdf7fb57bc8ae0845174c6f2e731211af7439b3`.
