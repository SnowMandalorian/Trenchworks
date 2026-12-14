# Dense working-copy kernel

Source: [SnowMandalorian/Trenchworks, eva/iron-foundry-large-stl](https://github.com/SnowMandalorian/Trenchworks/tree/4357d8e9645c4d45ba40e2e38c4a738ba9e12859/src/foundry).
Pinned commit: `4357d8e9645c4d45ba40e2e38c4a738ba9e12859`.

These files are byte-identical to the source at that revision (SHA-256):

```
d1a3c84ced2f13c53708f0eaeeb4f06239aa98d76cdec71c876739444f42bc84  dense.ts
115308d33271697db8bb380949fc9dc8aefc9d257a69763cfe6502ea8a93a8a9  denseEdit.ts
b9d4246a3a661cda681b81b0e8fc6cd8ae98946d95bb8a8ff560b41fe3ce2690  denseSolid.ts
```

`mesh.ts` is only a local type shim. The Studio worker and screen are separate from the pinned code. They constrain inputs and outputs to binary STL, 256 MiB and 5,000,000 faces. Only local Z cuts and Z ranges are exposed. Source geometry remains in the original File; no table pose, automatic grounding or mesh repair is applied. A successful result must have one closed output shell, pass retained-record, volume, bounds and cap checks, and survive re-reading its serialized STL.

This is a working-copy screen. It does **not** prove every seam is geometrically exact, rule out all embedded intersections, verify printability or imply a physical test. A successful cut can remain above the bed.
