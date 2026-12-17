# Mainland Brickell Baywalk at Brickell Key Drive

The 2.5 m walk now descends from the bridge approach onto a low, level strip by the seawall. The terrace stays uphill. The route follows the mainland south to the next inland junction. [Grade assumptions](../../approximations.md#mainland-brickell-baywalk-2060) · [Issue #2060](https://github.com/BigOleHealz/Video-Game/issues/2060)

## Player-height views

Each sheet pairs the original terrain on `e549ff6e1` (#2055, left) with the repaired terrain (right). Both directions appear at 14:00 and 22:00. The local game ran in Chromium WebGL2 with a quiet room. The camera was set 1.62 m above the loaded ground with the HUD hidden. These are fixed views, separate from the input tests. Coordinates are current world x, z in metres.

| Location | Camera positions | Low | Medium |
| --- | --- | --- | --- |
| Reported slope | [South](https://goytheftauto.live/?at=-1143.5,-7141,3.050) and [north](https://goytheftauto.live/?at=-1145.5,-7119,-0.090) | [Compare](quay-low.jpg) | [Compare](quay-medium.jpg) |
| Bridge approach | (−1177, −7148.32) and (−1143.8, −7140.8) | [Compare](join-low.jpg) | [Compare](join-medium.jpg) |
| Continuing along the seawall | (−1146, −7114) and (−1148.85, −7085) | [Compare](south-low.jpg) | [Compare](south-medium.jpg) |

## Grade and contact

The first three segments of w354196357 cover 259 m including the rounded turns. At 2,646 sections spaced at most 10 cm apart, we compared both edges and measured the longitudinal grade along eleven evenly spaced tracks. The table gives maxima. The full-width grade divides the edge height difference by 2.5 m.

| Check | Original | Repaired |
| --- | ---: | ---: |
| Full-width grade at the reported reach, through the first turn | 53.75% | 0.93% |
| Full-width grade on the approach through the first turn | 37.30% | 0.93% |
| Full-width grade on all three segments | 53.75% | 1.63% |
| Height difference between edges on all three segments | 1.344 m | 0.041 m |
| Longitudinal grade on all three segments | 36.06% | 4.68% |

Run `pnpm test --maxWorkers=1 tools/miami/src/ground-pack.test.ts -t 'mainland Baywalk'` to check grades on both axes over the shipped terrain. The regression samples the mesh bends at quarter-width intervals and at most 25 cm along either edge.

- Initial join and reload were tested on Low by walking from the bridge approach around the corner to z −7110 and back using the game’s forward input and yaw. All four 65 m runs ended at 100 health. The largest observed difference between server foot height and ground was 13.1 mm.
- On both tiers, 2,745 probes across the approach and first 70 m of waterfront found the drawn path within 0.11 mm of the ground after subtracting its intended 35 mm lift, before and after. The same probes passed after reloading Low, with no missing triangles.
- A local server Room with the shipped tables replayed walks both ways on the centreline and 0.775 m to either side, ending each at 100 health. The largest foot separation was 22 mm.
- A parked car was placed for testing. Six runs on the straight sections and two continuous drives around both turns stayed grounded throughout. At the south return a centreline attempt ran into the seawall. The successful route steered 0.75 m inland there. This remains a footway.
- The #1230 crossing tests cover the drive to the island and back, the deck profile and boat headroom. The crossing, shoreline, waterfront and bathymetry data are unchanged.
