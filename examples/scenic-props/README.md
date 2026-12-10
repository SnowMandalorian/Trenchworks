# Two original tabletop scenic props
Use **Import prop** in the editor, select one of the STL files below, choose its printed base (−Z), and set its longest dimension to the listed width. Both mount upright on the berm or trench floor; use only anchors accepted by the editor. Not wall attachments. No application library or tile mating geometry is changed.

| STL | Default footprint (mm) | Height (mm) |
| --- | --- | --- |
| cable-reel.stl — banded spool with blind axle opening | 14 × 14 | 10.2 |
| survey-cairn.stl — four asymmetric clipped stone courses | 16 × 11.52 | 8.6 |

The generator accepts widths from 12–20 mm (height unchanged). To regenerate the two original fixtures from the repository root, run `node --import tsx examples/scenic-props/generate.ts`. Scaling an STL in the importer instead scales **all** dimensions, including details. Kept at default size, both pass the project's one-shell, edge and maximum downward-overhang checks. Physical nozzle detail, adhesion, surface finish, actual printed fit and strength have not been verified. Print one coupon before making a batch.
