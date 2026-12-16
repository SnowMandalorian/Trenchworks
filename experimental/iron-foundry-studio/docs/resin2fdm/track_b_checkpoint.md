# Track B Checkpoint (Preserved Work)

All Track B research, custom tip-bucketing worker experiments, G-code contact audits, and Phase 3 WIP code are checkpointed and preserved separately so Track A delivery is not delayed.

## Preserved Location
- **Git Research Branch**: `research/resin2fdm-track-b` at commit `316cd16` (branched from `500893093223d6bcf5dd004c68fc938cffe431a7`).

## Summary of Track B Findings
| Fixture | Phase 1 (0.2 mm Unthickened Baseline) | Phase 2 (Custom Bucketed Tips + BVH Guard) |
| :--- | :--- | :--- |
| **Fixture 1 (`Combat Engineer`)** | `55 / 65` (`84.6%`), median `0.1235 mm`, worst `0.3943 mm` | `65 / 65` (`100.0%`), median `0.0592 mm`, worst `0.1334 mm` |
| **Fixture 2 (`Lieutenant`)** | `99 / 143` (`69.2%`), median `0.1262 mm`, worst `> 1.5 mm` (`Z=34.25–35.63 mm`) | `130 / 143` (`90.9%`), median `0.0652 mm`, `13` remaining (`11` at `Z=34.2–35.3 mm` where `in_mini(z-0.12)=True`) |

## Resolution in Track A
- Benchmarking unmodified `Resin2FDM Advanced v1.6.1` (`official_reference_benchmark.md`) established that official defaults already achieve `65 / 65` (`100%`) on Fixture 1 and `140 / 143` (`97.9%`) on Fixture 2, and confirmed the `Z = 34–35 mm` Lieutenant contacts are top-of-figure support start anchors rather than dropped bottom-up overhangs.
