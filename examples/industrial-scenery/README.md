# Industrial yard set · original 28–32 mm tabletop scenery

| Part | Nominal dimensions (X × Y × Z, mm) | Shape |
| --- | --- | --- |
| [Louver box](louver-box.stl) | 16 × 9 × 5.3 | A low cast housing with five pitched cooling vanes. |
| [Kiln stack](kiln-stack.stl) | 9.6 × 9.6 × 14 | Tapered octagonal brick stack on a square footing with a flared lip and blind flue. |

![Louver box](louver-box.svg) ![Kiln stack](kiln-stack.svg)

Import each STL with mounting face **−Z**. Set **Longest dimension** to **16 mm** or **14 mm**, respectively. Both pieces are upright on the berm or trench floor; use the editor's valid placements. These are solid scenic miniatures, not working vents.

Run `node --import tsx examples/industrial-scenery/generate.ts` to regenerate both STL files and isometric preview illustrations from the actual geometry. Parametric widths (12–20 mm) alter the vent row count; stack heights (12–18 mm) change shaft length. Nominal vane spacing is 1.3 mm, vane root 1.5 mm, and the 0.5 mm ridge narrows only at its top. Use a 0.2 mm nozzle for finer ridges. Positive closed geometry and downward-angle checks do not establish detail resolution, bonding or real-world fit. A test print is still needed.
