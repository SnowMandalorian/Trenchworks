# Graven Bastions 01.1

Status: BLOCKED / source checkpoint

- reference gate: FileNotFoundError(2, 'No such file or directory')
- neon-gb-01: not built
- neon-gb-02: not built
- neon-gb-03: not built
- neon-gb-03-hd: not built
- neon-gb-04: not built
- neon-gb-05: not built
- neon-gb-06: not built
- coupon gate
- WASM development backend used; native manifold3d release run required

Reproduce with `python source/build_wave01.py --repo /path/to/Trenchworks`. Physical fit and slicer validation remain pending.

## Development evidence

The native package could not be installed. A development-only Manifold WASM run generated the 508-facet coupon and Cathedral Bastion canary (179,234 facets, one watertight shell, zero degenerate triangles, 182 over-limit facets). Earlier canary had 2,036 over-limit facets. The revised grid and bounded local relaxation substantially reduced the defects. See validation/cathedral-development.json. Coupon passed actual TypeScript validator; native release gate remains blocked. The exact reference binaries were analyzed through GitHub independently; local mating comparison against those full files remains pending. The upper bound on face differences via the common analytic reference is 0.000033153 mm². Continuous 32 mm swept base clearance for Cathedral Bastion passed. Other six variants not regenerated. Iron Gate 33 mm sweep and Redoubt 33 mm turret deck remain unverified. The native CSG replacement preserves the local SDF recess subtraction; the alcoves are carved in the combined local field rather than a separate post-Boolean analytic cut. No release ZIP or collection-wide contact sheet is claimed. No physical magnet fit or slicer validation.
