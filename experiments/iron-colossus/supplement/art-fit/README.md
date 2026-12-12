# Cathedral of Ash | 01. Architectural fit only

**The shrine's measured seat clears digitally. Neither architectural substitute fits.**
Do not fabricate a substitute socket from a single matched dimension.

This one private Blender study uses the same 360 × 240 mm plan, x = 180 seam and
z = 40 bearing datum as the companion section experiment. Its two plain blocks
are exhibition mounts, **not** renders of the engineering plates or a finished
berm. The 32 and 40 mm discs are size gauges, not clearance proofs. The seated
parts were checked numerically against the section lane's three pockets, not
against the plain blocks shown. The joints have no physical verification.

| Station | Geometry in this view | Measured result (mm) |
|---|---|---|
| Left facade, (88,182) | Terrain4Print Gothic ruin corner, **not BA-001**. Uniform scale 0.6884, matching the 97.922 reported window span. | Overall 97.922 × 114.161 × 67.178, not 97.922 × 12.280 × 87.640. The lowest 1.6 mm is 111.657 deep against a 12.680 pocket: **fails**. |
| Left return, (23,123) | Two Devon Jones / OpenForge colonnades, **not BA-268 Q**. Rotated 90° and scaled 1.01611 for combined length 101.611. | Combined depth across the base band 25.403 vs 13.125 pocket: **fails**. Two spans are not an interchangeable wall. |
| Shrine, (243,172) | Exact BA-272, Smithsonian Cosmic Buddha STL. Apply the common 0.03 transform, then translate by (243,172,40). | Overall 19.069 × 9.514 × 45.441. Lower band 13.245744 × 8.227873, center (243.057026,171.357435). Padded seat clears 0.200 per side on all four sides. **Envelope only**. |
| Boulder, (305,172) | Exact BA-274, Rico Cilliers / Poly Haven 1K glTF and bin. Local (x,y,z) → (x,-z,y), then 31.25 mm per metre (1:32) for this display. | Overall 39.754 × 57.198 × 31.370. Whole placement, studio finish, no physical seat modeled. |

The two named BA assets were matched to the supplied benchmark by SHA-256;
the substitutes were matched to their own source digests only. Source URLs,
authors, hashes, original and imported face counts and measured spatial bounds:
see ash-scene.json. No artist originals or printable derivatives are included.

The full STL check takes extrema over all vertices in the first 1.6 mm and every
edge crossing the band ceiling at z = 41.6. Rectangular world-coordinate bounds,
not a topology or interference analysis. seats.json contains the matching pocket
data from section/ash-frame/report.json. Negative gaps mean overrun. The seat
computation deliberately uses untouched sources, not Blender's import.

This does not complete the brief: no BA-001 or BA-268 connector edits, rubble
crop, trench, scatter, four-angle inspection, slicing or physical print. Recover
and measure the actual architecture before cutting adapter feet or choosing seams.

Rebuild with extracted personal originals under a single folder using the
filenames in sources.json (a 12-character digest prefix and hyphen also accepted):
~~~text
blender -b -t 6 --factory-startup --python-exit-code 1 -P ash.py -- --sources ORIGINALS --output NEW_FOLDER --scene ash --size 1500 --samples 6
python seat.py ORIGINALS
~~~
The second command uses Python with NumPy and reads the included scene ledger
next to seat.py. To audit a new run, copy seat.py and seats.json beside the
new ash-scene.json. This is a private companion to Iron Colossus, not an editor mode.
