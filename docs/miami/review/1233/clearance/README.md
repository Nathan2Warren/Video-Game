# Clearances under I-395 and I-95 · #1233

On the NW 1st Avenue street strip the lowest standard collision box left 2.909 m of headroom. The updated model leaves 4.209 m there and 4.213 m using the Miami zone fit. The [register](../../../approximations.md) lists all 20 changes and their assumptions. The measurements are in-game clearances. The beam depths are estimates.

Local Chromium WebGPU, 1080 × 608, on the #2048 base before integration. The views use the live server and client with the HUD hidden and a fixed debug camera. The comparison views on NW 1st and all other fixed street views include the final joint and Low streaming fixes. The boat and player runs predate those client fixes. The player runs also predate the final 3.49 m setback on a different street. Start at [Biscayne](https://goytheftauto.live/?play&at=i-395) or [the river](https://goytheftauto.live/?play&at=-2218,-7648,0.708). The river start faces up the tested reach from packet (−6718, 540) towards (−6795, 450). A speedboat was staged beside the player and boarded with E for the boat views. The links identify positions for replay once deployed.

## NW 1st Avenue

| Quality and hour | #2048 | New |
|---|---|---|
| Low 14:00 | ![low first 14](prior-low-first-14.jpg) | ![low first 14](low-first-14.jpg) |
| Low 22:00 | ![low first 22](prior-low-first-22.jpg) | ![low first 22](low-first-22.jpg) |
| Medium 14:00 | ![medium first 14](prior-medium-first-14.jpg) | ![medium first 14](medium-first-14.jpg) |
| Medium 22:00 | ![medium first 22](prior-medium-first-22.jpg) | ![medium first 22](medium-first-22.jpg) |

## Westbound I-395 at the MacArthur joint

The Low camera saw an abrupt end above the street. Downtown owned the joint tile, so the client could unload the adjoining MacArthur deck. Both joint tiles now request both parts for rendering with the usual range and departure slack. The 5 cm exposed edges at the change of width are capped. The road stays open. The largest increase in scene draws between the two Low capture passes at either joint was 14, on the eastbound side at night.

| Low, 14:00 before the streaming fix | Low, 14:00 after |
|---|---|
| ![Low without MacArthur](partial-low-approach-14.jpg) | ![Low with MacArthur](low-approach-14.jpg) |

## Driving checks

In three separate Low sessions a player joined beside a staged car, boarded with E and drove with W. No client corrections were recorded during these runs. The distances are observed travel from the server. The repeatable `miami-tables.test.ts` routes cover longer strips with the usual streaming street colliders. They also check North Miami Avenue, southbound Biscayne and the diagonal link at the westbound joint.

| NW 1st Avenue · 92.7 m | NW 4th Street · 78.7 m | NW 10th Street · 132.5 m |
|---|---|---|
| ![NW1](NW1.jpg) | ![NW4](NW4.jpg) | ![NW10](NW10.jpg) |

## Other views

The aerial and bay views record current coverage. The stacked ramps and SR 970 are missing, and the expressways are hard to distinguish behind the waterfront. The barrier view shows the existing I-95 end wall. There is no completed ramp foot here to verify.

| Location | Low 14:00 | Low 22:00 | Medium 14:00 | Medium 22:00 |
|---|---|---|---|---|
| Biscayne Boulevard | ![low biscayne 14](low-biscayne-14.jpg) | ![low biscayne 22](low-biscayne-22.jpg) | ![medium biscayne 14](medium-biscayne-14.jpg) | ![medium biscayne 22](medium-biscayne-22.jpg) |
| Southbound between relocated supports | ![low biscayne south 14](low-biscayne-south-14.jpg) | ![low biscayne south 22](low-biscayne-south-22.jpg) | ![medium biscayne south 14](medium-biscayne-south-14.jpg) | ![medium biscayne south 22](medium-biscayne-south-22.jpg) |
| Skew street at the westbound joint | ![low approach 14](low-approach-14.jpg) | ![low approach 22](low-approach-22.jpg) | ![medium approach 14](medium-approach-14.jpg) | ![medium approach 22](medium-approach-22.jpg) |
| I-95 / I-395 | ![low interchange 14](low-interchange-14.jpg) | ![low interchange 22](low-interchange-22.jpg) | ![medium interchange 14](medium-interchange-14.jpg) | ![medium interchange 22](medium-interchange-22.jpg) |
| Distributor site | ![low distributor 14](low-distributor-14.jpg) | ![low distributor 22](low-distributor-22.jpg) | ![medium distributor 14](medium-distributor-14.jpg) | ![medium distributor 22](medium-distributor-22.jpg) |
| I-95 from the Miami River | ![low boat 14](low-boat-14.jpg) | ![low boat 22](low-boat-22.jpg) | ![medium boat 14](medium-boat-14.jpg) | ![medium boat 22](medium-boat-22.jpg) |
| I-95 closed end | ![low closure 14](low-closure-14.jpg) | ![low closure 22](low-closure-22.jpg) | ![medium closure 14](medium-closure-14.jpg) | ![medium closure 22](medium-closure-22.jpg) |
| Bay skyline | ![low bay water 14](low-bay-water-14.jpg) | ![low bay water 22](low-bay-water-22.jpg) | ![medium bay water 14](medium-bay-water-14.jpg) | ![medium bay water 22](medium-bay-water-22.jpg) |

## Browser counters

The table shows whole-scene maxima and p95 animation frame intervals over 120 frames at each hour. The 60 Hz display limits these timings. Low draw counts at Biscayne and Downtown matched #2048. NW 1st went from 101 to 102 in daylight and 109 to 112 at night. The total contribution from all expressway meshes remains unisolated. No claim about GPU frame times, initial download size or peak startup memory.

| View | Tier | Hour | Draws | Triangles | p95 ms |
|---|---|---:|---:|---:|---:|
| Biscayne | low | 14 | 108 | 198,006 | 16.7 |
| Biscayne | low | 22 | 116 | 229,704 | 16.7 |
| NW 1st | low | 14 | 102 | 148,674 | 16.7 |
| NW 1st | low | 22 | 112 | 181,757 | 16.7 |
| Downtown | low | 14 | 151 | 302,381 | 16.8 |
| Downtown | low | 22 | 163 | 348,910 | 16.7 |
| Biscayne | medium | 14 | 180 | 686,525 | 16.8 |
| Biscayne | medium | 22 | 193 | 748,902 | 16.7 |
| NW 1st | medium | 14 | 157 | 461,970 | 16.7 |
| NW 1st | medium | 22 | 169 | 495,685 | 16.7 |
| Downtown | medium | 14 | 270 | 856,709 | 16.8 |
| Downtown | medium | 22 | 283 | 898,258 | 16.8 |

Across all 64 fixed-camera samples, including unpublished angles, Low peaked at 175 draws and 512,769 triangles. Every sample reported zero light key changes.
