# Canopy Park at 6th Street · #2059

The paths at **(3564, −8325)** now meet on one sloping surface. On the
2.5 m walk through the bend the worst edge-to-edge height difference fell
from **95 cm to 8 cm**. The lower walk still drains towards the lawn.

[Approach A](https://goytheftauto.live/?at=3575,-8319,1.071) ·
[Approach B](https://goytheftauto.live/?at=3556,-8333,-2.356) ·
[Original survey](../2021/west.jpg) ·
[Estimated levels](../../approximations.md#canopy-park-at-6th-street-2059)

![Before and after from A, then B. Low day and night above Medium day and night.](west.jpg)

Local WebGL2, 1.62 m above ground with the same pitch for each pair.
Each tier shows 14:00 and 22:00. These are fixed cameras with the HUD hidden.
The links use current world coordinates and show whichever build is live.

## Grade check

The [#2021 screen](../2021/README.md#repeat-the-screen) sampled each curved
walk at intervals up to 1 m. Values are peak absolute grades in percent.
Across measures short sections, while span covers the full width.
The roughly 40% pitch in the survey is on the branch sharing the junction.
The baseline here includes the #2053 streets at `3328e41bc`.

Walk | Along | Across | Span
---|---:|---:|---:
Bend w1232070228 | 27.23 → 9.25 | 42.10 → 9.68 | 38.05 → 3.31
Branch w1232070230 | 39.98 → 8.47 | 24.20 → 3.42 | 24.20 → 3.07
Loop w1232070229 | 35.34 → 10.66 | 21.71 → 6.81 | 18.98 → 5.22
East link w1232070231 | 28.75 → 7.80 | 37.83 → 4.56 | 32.66 → 2.71
Short link w1499914789 | 19.47 → 2.26 | 6.61 → 1.45 | 1.51 → 1.45
Service entrance w1499914790 | 7.28 → 1.57 | 27.13 → 2.84 | 22.19 → 1.56

Only 106 lattice heights change in two tiles. All 14,877 comparisons at
25 cm intervals or less along and across both 6th Street approaches and
the circle matched the original heights exactly. The road and planting
tables are unchanged. The independent district review remains with #1544.

## Player checks

- In a local server Room with ambient actors disabled, player inputs
  covered all six walks, the frontage path between West Avenue and Alton
  Road, the service drive and the named camera route in both directions.
  All 18 walks finished at full health over 624 m combined.
- A staged car drove the line between the two approaches, the service
  drive and both sides of 6th Street in both directions at about 6 m/s.
  All 1,193 ticks stayed grounded. The drive tests surface contact and
  keeps the footways out of the motor graph.
- A browser player walked A to B and back on Low, then repeated both legs
  after a full reload. All four runs finished at full health with zero
  frame errors and a peak server foot-to-ground difference of 1.3 cm or less.
- At five points per section at intervals up to 20 cm, the visible path
  triangles matched the shared ground within 0.5 mm after the 35 mm
  paving lift. No missing paving in 15,020 checks over Low and Medium
  and another 15,020 on Low at join and reload.
- At the repaired cameras Low peaked at 137 draws and 379,739 triangles.
  Medium textures peaked below 395 MB. No performance limits changed.

Map data © OpenStreetMap contributors via Overture Maps.
