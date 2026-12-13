# Terrain Designer v0.2 release candidate

> Historical handoff. For the installed Windows release, current limits and workflow, see [Production](PRODUCTION.md).

This branch is experimental. The stable main branch is unchanged. Do not treat a successful mesh-screening report as support-free or physical qualification.

## Consolidated scope
- Eva's four scenic import samples: cable reel, survey cairn, louver box, kiln stack (base branch).
- Four-Way Cross (#36), Iron Frontier/Battlefield Designer (#37).
- Siege Lines original 16 scenic assets + four HD variants source/handoff (#38).
- Siege Lines four complete tile source/handoff (#39).
- New preparation script, lazy asset catalog, visual browser test and visible v0.2 RC version.

The four complete tiles have not been integrated into the editor; do not route complete tiles through the prop importer. Graven Bastions remains in corrective engineering and is excluded. Decorative terrain art preview and print diagnostics are separate prototypes and need integration review. Do not alter geometry thresholds, interface dimensions, or nozzle contracts to increase catalog counts.

## Reproduce the candidate
Requires Node 22+, pnpm 10, Python 3.12, and the project's locked JS dependencies. From the repository root:
```sh
python -m pip install -r examples/siege-lines/source/requirements.txt
python scripts/prepare-siege-lines.py
pnpm install --frozen-lockfile
pnpm test
pnpm build
pnpm preview
```
On Linux use xvfb-run -a before the Python generation command if headless rendering requires a display. For a smaller experiment use --standard-only; --no-thumbnails skips render generation. The preparation script builds and verifies actual STL files in a temporary directory, then copies generated catalog and binaries into src/assets/siege-lines. It does not replace the checked-in historical handoff manifest. Vite bundles the assets as separately loaded URLs. A source-only checkout explicitly shows that the Siege Lines collection has not been built.

In the app, expand **Siege Lines collection** inside the parts library, search by name/category, choose a sample and confirm Add to library. The catalog supplies stock dimensions and default candidate snap zone. Place the new part normally. Imported assets retain the existing editor validation and project persistence. Each variant is a candidate; any fused/hybrid export rejection is meaningful. Use the existing guard and inspect slicer paths rather than bypassing it.

## CI and artifacts
The candidate-only GitHub Actions workflow regenerates the pack, verifies the meshes, runs pnpm tests/build, then executes production browser tests for four-way shape, the four scenic samples, the generated catalog, and Iron Frontier. The build artifact is named unqualified until the browser checks pass. The generated-assets artifact can be extracted into src/assets/siege-lines/ by an environment that cannot run Python. Generated files are not yet committed to the release branch. Actual runner results must be checked before promotion.

## Release gates
- Combined TypeScript and geometry tests, production build.
- Browser tests: library import, placement, project persistence, four-way export, battlefield assembly/export.
- Validate all candidate prop variants individually through the actual importer and export paths; the catalog smoke test checks one representative only. Slicer and physical prints remain outstanding.
- Complete tile loading, scale, rotation, official mating and export validation before any tile-library claim.
- Owner confirms the updated AI Studio/local preview displays v0.2 RC and the expected available catalog. AI Studio sync capability is still being assessed separately.

Keep main stable until coordinator review and owner approval. No claims of successful browser execution until CI or another environment actually executes the tests.
