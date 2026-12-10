# Graven Bastions Wave 01.1 — engineering checkpoint

**Blocked for production release.** This is an isolated artist branch. No shared application geometry, UI, or official validators were edited. The original Wave 01 source was recovered from the previous Neon handoff. The six designs plus Reliquary HD are retained.

From a checkout of Trenchworks (Node 22.12+ and Python 3.13 recommended):

```sh
python -m venv .venv
# activate .venv for your platform
python -m pip install -r Graven-Bastions/source/requirements.txt
python Graven-Bastions/source/build_wave01.py --repo .
```

The runner requires the official repository's two example STLs and TypeScript validator. It publishes the full release ZIP only when every geometry gate passes, and exits non-zero otherwise. Source ZIPs remain available for engineering review. Native manifold3d is required for a release; the optional WASM adapter is explicitly development-only. The native dependency pin is a proposed version and could not be installed in this environment.

See `validation/` and `HANDOFF.md` for actual evidence, including the coupon, reference-blob analysis and Cathedral Bastion canary. STL geometry uses Z-up millimeters; only the coupon is a verified standalone test artifact, with actual magnet fit untested. Do not place the blocked canary in a print-ready gallery.
