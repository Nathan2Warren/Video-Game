# Commodore and Rickenbacker trails on the mainland

At (−2613, −5416) the two edges of the 2.5 m Commodore Trail differed
by up to **1.48 m**. They now differ by at most **4 cm** within 22 m
of that point. At the fork the maximum difference across either trail
fell from 96 cm to 3.4 cm. The higher road still runs beside the walk.

## Player views

The [original walk review](../2021/README.md) shows the
[Commodore bank](../2021/rick.jpg) and [Rickenbacker fork](../2021/trail.jpg).
To repeat the approach, append the values below to `?at=` on a Miami build.
They are world x, z and yaw. The local game captures use eye height 1.62 m,
looking down the path at the join. Rows show Low and Medium at 14:00 and
22:00. Read each pair from left to right.

| Approach | A | B |
| --- | --- | --- |
| [Commodore bank](rick.jpg) | `-2619,-5424,-2.498` | `-2607,-5408,0.644` |
| [Rickenbacker fork](trail.jpg) | `-2585,-5234,-2.356` | `-2573,-5222,0.785` |

Following the Commodore Trail through the fork used to strand walkers on
opposite sides of the causeway. The [two low passages](passages.jpg)
show the route beneath each carriageway from both directions after grading.
Minimum clearance from the ground to the underside of the road is 2.24 m
eastbound and 2.05 m westbound. The low path stays at least 35 cm above
the game water level and drops toward the shore under both spans.

## Measurements

The [NOAA orthophoto](https://www.fisheries.noaa.gov/inport/item/71599)
for [tile 579000e2850000n](https://coastalimagery.blob.core.windows.net/digitalcoast/MiamiFL_RGBN_2023_9996/579000e2850000n.tif)
shows the mainland alignment and shore entrances. The map traces come from
[© OpenStreetMap contributors](https://www.openstreetmap.org/copyright) via
Overture Maps. The [height estimates](../../approximations.md#commodore-and-rickenbacker-mainland-trails-2063)
keep the existing bridge cut, deck joins and seawall crest.

The local screen sampled the curved paving about every 10 cm at seven
points across each row. Crossfall is the absolute height difference
between the edges divided by width. The fork includes both arms within
14 m of (−2585, −5234).

| Section | Peak crossfall before | Peak crossfall after |
| --- | ---: | ---: |
| Commodore bank | 59.09% | 1.58% |
| Commodore side of fork | 38.26% | 1.36% |
| Rickenbacker side of fork | 37.49% | 0.90% |
| Entire Commodore w135234445, 431 m | 59.09% | 7.81% |
| Entire Rickenbacker w135234458, 60 m | 37.49% | 4.25% |

The largest remaining full-width tilt is at the unchanged far end near
(−2649, −5463). The steepest short segment along either trail is 11.6%.
Both routes were walked on the centre line and about 1 m to either side,
then ridden by bicycle in both directions. Car checks covered the approaches,
ramp, toll road, both decks and lower passages in a traffic-free local room.
Across 270,044 samples of the nearby roads the driving surface stayed fixed.

The regression uses the shipped terrain and the client's curved path edges.
It checks along and across both trails, including the fork, water level,
drainage and overhead clearance. Run it from the repository root.

```sh
pnpm test --maxWorkers=1 packages/client/src/miami/mainland-trails.test.ts
```

Local Chromium walked both ways at the bank, fork, middle slope and both
underpasses on first load and again after a page reload on Low. Health
stayed at 100. The maximum difference between feet and terrain was 1.7 cm
or less. For each rendering tier, 12,455 checks against the nearby paving
triangles found no gaps and at most 0.5 mm of error after accounting for
the 35 mm draw offset. The Low reload repeated that result.
