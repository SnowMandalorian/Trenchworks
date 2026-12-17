# Local discovery: what a match means

No model upload, credentials, new ML runtime or source changes. Reuse Shelf measurements
(full STL extents, assumed millimeters), catalog and the existing display sample. Keep
the hash and user edits authoritative. A category override and a complete list of
replacement tags are independent. Removing an override restores live suggestions.

Name / catalog title (0.84), catalog category (0.78), metadata tags (0.57) and the
two nearest folders (0.38) supply decreasing evidence. Corroboration and a compatible
infantry or base shape slightly boost confidence; ambiguous competing categories
score 0.55. Below 0.65 abstain. These are heuristic weights, **not**
probabilities. Geometry alone is not enough to call a round part a base. A folder
called Tanks may equally hold a hatch. Tags can still expose a corner, stairs,
a T-junction, a trench wall or the shape when the primary category is uncertain.
An infantry-scale marker is a text clue, not proof of doorway clearance.

- Nominal A1 fit = finite positive extents up to 256 mm as imported. No search over
  rotations, supports, brim, exclusion zones, tolerances or scaled instances. A
  review flag is only a cue; absence never certifies topology or printability.
- Similar size compares sorted extents within 15% per axis. Potential copies need
  matching triangle counts and a sub-0.001-unit match on sorted extents, but may
  still be unrelated. Only matching valid SHA-256 hashes count as exact copies.
  Apparent sets use common catalog collections or nearby directory names.
- Visual neighbors use coarse normalized XYZ proportions and three projected
  8×8 occupancy grids sampled from at most 512 display vertices. Compare intersection
  over union (≥0.72); no preview means no visual vote. This low-cost local variant
  draws on the multiple-view rationale of
  [Chen et al.](https://doi.org/10.1111/1467-8659.00669), not their full descriptor.
  No image API or pixel readback. Vertex density, pose, sampling order and orientation
  affect matches. It cannot identify units, infer characters or justify deleting files.

## Evidence

From experimental/iron-foundry-studio, with workspace dependencies installed:

    node --import tsx --test tests/toyboxIntelligence.test.ts
    python tests/toyboxPilot.py "PATH_TO_PRIVATE_PILOT.zip"

Four tests passed on Node 24.24.0. Private Battlefield Foundry pilot: 30 actual
filenames with recorded raw bounds and facet counts, no baseline tags/titles or
creator names supplied to classifier. 18 suggestions and 12 abstentions. All eight
trench entries returned Trenches & fortifications. Two fortifications surfaced
as Barricades & walls. Pilot categories such as industrial are not one-to-one
with functional workshop categories. This is coverage, not general accuracy.
No preview similarity, STL decoding, printing or Windows UI tested by that pilot.

Cloud Node sanity measurement, four runs over 5,000 synthetic Shelf metadata rows
cycling between a trench wall, a supported infantry body, tank and unknown:
50–137 ms for classification, 11–15 ms for one-to-many relations without
preview buffers. Do not extrapolate to frame times or GPU performance.
