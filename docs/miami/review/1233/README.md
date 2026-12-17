# I-95 and I-395 · #1233

**Follow-up** · [Street clearances, drives and comparison views](clearance/README.md). The original #2042 observations below describe the earlier build.

Local game review on the original three-ticket stack, before rebasing onto main. The bridge geometry is unchanged. The screenshots include the other two bridge changes and do not capture subsequent unrelated changes on main. Chrome WebGL2, 1080 × 608, HUD hidden, fixed debug cameras. Start at `?play&at=i-395`.

The two modeled river decks have no support in the charted area. The third span, the location of the 22.8 m opening and actual girder depths remain unresolved. Sixteen modeled sections fall short of their street clearance targets.

See [measurement limits and open items](../../approximations.md).

## I-95 from the Miami River

| Quality | 14:00 | 22:00 |
|---|---|---|
| Low | ![I-95 from the Miami River, low at 14:00](low-river-14.png) | ![I-95 from the Miami River, low at 22:00](low-river-22.png) |
| Medium | ![I-95 from the Miami River, medium at 14:00](medium-river-14.png) | ![I-95 from the Miami River, medium at 22:00](medium-river-22.png) |

## I-395 eastbound at the MacArthur joint

| Quality | 14:00 | 22:00 |
|---|---|---|
| Low | ![I-395 eastbound at the MacArthur joint, low at 14:00](low-joint-14.png) | ![I-395 eastbound at the MacArthur joint, low at 22:00](low-joint-22.png) |
| Medium | ![I-395 eastbound at the MacArthur joint, medium at 14:00](medium-joint-14.png) | ![I-395 eastbound at the MacArthur joint, medium at 22:00](medium-joint-22.png) |

## I-395 over Northwest 1st Avenue

| Quality | 14:00 | 22:00 |
|---|---|---|
| Low | ![I-395 over Northwest 1st Avenue, low at 14:00](low-viaduct-14.png) | ![I-395 over Northwest 1st Avenue, low at 22:00](low-viaduct-22.png) |
| Medium | ![I-395 over Northwest 1st Avenue, medium at 14:00](medium-viaduct-14.png) | ![I-395 over Northwest 1st Avenue, medium at 22:00](medium-viaduct-22.png) |

## Render counters

One sample per screenshot. All samples had zero light-key changes. Frame time and sustained performance were outside this capture.

| Camera | Tier | Hour | Draw calls | Triangles | Texture MB |
|---|---|---:|---:|---:|---:|
| I-395 eastbound at the MacArthur joint | low | 14 | 132 | 333,201 | 152.59 |
| I-395 eastbound at the MacArthur joint | low | 22 | 139 | 337,718 | 152.63 |
| I-95 from the Miami River | low | 14 | 145 | 330,350 | 136.90 |
| I-95 from the Miami River | low | 22 | 153 | 362,006 | 136.90 |
| I-395 over Northwest 1st Avenue | low | 14 | 103 | 135,395 | 139.35 |
| I-395 over Northwest 1st Avenue | low | 22 | 111 | 167,186 | 139.35 |
| I-395 eastbound at the MacArthur joint | medium | 14 | 199 | 746,130 | 426.81 |
| I-395 eastbound at the MacArthur joint | medium | 22 | 210 | 751,563 | 426.94 |
| I-95 from the Miami River | medium | 14 | 279 | 733,674 | 444.60 |
| I-95 from the Miami River | medium | 22 | 696 | 1,638,790 | 444.60 |
| I-395 over Northwest 1st Avenue | medium | 14 | 155 | 445,501 | 447.05 |
| I-395 over Northwest 1st Avenue | medium | 22 | 165 | 478,032 | 447.05 |
