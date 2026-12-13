# Licence gate (Black Archive / asset shelf)

Fail-closed gate for third-party terrain. Recovery audit (#60) found no
licence field and no gate, with ~18 ND / ~15 unknown in the shelf; the
286-row Black Archive catalog confirms it: zero rows carry a licence.

## Schema (add to every catalog row)
`licence` (e.g. `CC0`, `CC-BY-NC-ND-4.0`, `proprietary`, `unknown`),
`licence_source_url`, `licence_verified_at` (ISO date), `licence_notes`.
"Free" is a price, never a licence, and is never inferred as permissive.

## Rules
- Unknown/unrecognised licence: derivative export, redistribution and
  commercial use are **held**; personal use warns.
- Recorded but unverified (no source URL + date): held for the above.
- ND / proprietary: processed/kitbashed export blocked; project policy
  also blocks redistribution of third-party ND/proprietary meshes.
- NC blocks commercial use; BY adds attribution, SA adds share-alike
  obligations to the decision record.

## Use
```
python3 licence_gate.py <catalog.json|csv> --operation derivative_export [--strict] [--json]
python3 licence_gate.py <catalog.json> --migrate-out catalog.licenced.json
python3 -m unittest test_licence_gate -v
```
`--migrate-out` adds the fields defaulting to `unknown`; it invents no
licences. Backfill each row from its source page before export/sharing.
Tooling only, not legal advice; when in doubt, hold.
