# MacArthur Causeway mainland paths · #2062

Both cycle paths climb on the high side of the retaining edge. The road barriers sit farther
inboard. The [NOAA image and height assumptions](../../approximations.md#macarthur-causeway-mainland-paths-2062)
and the [district review](https://github.com/BigOleHealz/Video-Game/pull/2058) informed this
local check for [#1547](https://github.com/BigOleHealz/Video-Game/issues/1547).

| Mainland path | North · w230521237 | South · w230521236 |
| --- | ---: | ---: |
| Look east | [To the bay](https://goytheftauto.live/?at=-915,-9553,-1.446) | [To the bay](https://goytheftauto.live/?at=-908,-9505.8,-1.480) |
| Look west | [Toward Downtown](https://goytheftauto.live/?at=-898,-9555,1.681) | [Toward Downtown](https://goytheftauto.live/?at=-893.8,-9507,1.633) |
| Upper end, packet-local x, z | −5397.1, −1366.9 | −5393.8, −1319.0 |
| Distance outboard of loaded asphalt at this x | 11.05 m | 7.99 m |
| Largest height difference across the last 25 m | 1.015 m → 9 mm | 575 mm → 7 mm |
| Steepest grade along either edge or centre in those 25 m | 27.2% → 4.2% | 14.0% → 6.0% |
| Largest height difference across the full mainland path | 51 mm | 98 mm |

Measurements use the decoded, curved ribbons, including the lower approaches and tile boundaries.
The last 25 m is measured west from the bridge cut. Samples were at most 2.5 cm apart.
The steepest short edge samples farther inland are 13.6% and 12.7%, near lattice corners.
The ground at the two bridge cuts differs by about 1 cm from the road level at the same x. The drawn
paving adds its usual 35 mm. The game ends both mainland ribbons at their mapped bridge cuts.
There is no separate walk slab over the water here. Neither path cuts across a barrier into traffic.
This review covers the mainland only. The bridges, their barriers and clearances stay with #1227 and #1233.

## Player-height comparisons

Local WebGL2 on the original ground at `747f05f71` and the repaired ground. Each pair uses
the same plan position and target, with the camera 1.62 m above the loaded ground.
These are fixed views. The movement checks below used player input separately.

![North path, east and west before and after on Low and Medium by day and night](mac.jpg)

![South path, east and west before and after on Low and Medium by day and night](macsouth.jpg)

## Traversal and collision

- A local server Room with the built Miami tables, lamps, trees and street furniture loaded walked
  the full north and south paths both ways, about 1.15 km total. All four passes ended at 100 health.
  Maximum difference between foot height and ground was 11 mm.
- Staged bicycles covered the same four routes in 5,769 riding ticks, all grounded. The north
  riding line passed 38 cm north of centre to stay clear of the highway lamps.
- Cars drove four clear sections both ways, including each upper join, with 1,632 grounded ticks.
  A straight car run through the entire north walk is obstructed by existing highway lights and
  bus-stop furniture. Those fixtures remain. These are cycle paths with no car routing.
- A real Low client walked the upper 33–36 m of each route out and back on join and after
  reload. All eight keyboard passes ended at 100 health with no frame errors. The largest
  server foot gap was 23.2 mm. Ambient traffic and pedestrians were off for these checks.
- On Low and Medium, 28,880 probes checked nearby loaded paving triangles at five positions
  across each ribbon. No gaps. Maximum deviation from ground plus the paving lift was 0.27 mm.
  Another 8,232 probes at join and reload covered the upper approaches with no holes.
- The local fixed views peaked at 158 draws, 471,284 triangles and 134.1 MB of textures on Low,
  and 532 draws, 1,458,381 triangles and 411.1 MB on Medium. Zero light key changes.
  The terrain uses four existing tiles, 378 additional quadtree leaves and 133 more compressed
  bytes on `c64404f5d`. Building bases, surveyed controls, deck links and waterfront data were unchanged.
  Shared ground also moves under the immediately adjoining slip roads. The largest sampled
  centreline shifts there were 0.99 m north and 0.66 m south. No road or barrier moved in plan.
