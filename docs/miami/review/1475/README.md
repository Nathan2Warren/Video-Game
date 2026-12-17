# Museum Park · #1475

[Walk the park](https://goytheftauto.live/?at=museum-park) · [Bay frontage](https://goytheftauto.live/?at=-900,2950) · [Pérez Art Museum Miami](https://goytheftauto.live/?at=perez-art-museum-miami) · [Frost Science](https://goytheftauto.live/?at=phillip-and-patricia-frost-museu) · [Night](https://goytheftauto.live/?at=museum-park&time=22)

Local production build, 17 December 2026. The links above target the public game and depend on release. Photographs stay at their sources. The pull request pairs them with game views. Compare the original [Frost](frost/) and [park](lawn/) reviews.

| Location | Day | Night |
| --- | --- | --- |
| PAMM bay stair | ![PAMM wall and gardens](bay/stairs-low-14.jpg) | ![Bay stairs after dark](bay/night-medium-22.jpg) |
| Ferré waterfront | ![Crest break at the northern plaza](bay/edge16-low-14.jpg) | ![Waterline at night](bay/seawall-medium-22.jpg) |
| Park | ![Lawn and museums](bay/wide-low-14.jpg) | ![Lawn after dark](bay/lawn-low-22.jpg) |
| Frost | ![South-facing opening](bay/front-medium-14.jpg) | ![Planetarium lighting](bay/globe-medium-22.jpg) |

## Museum Park acceptance evidence

- **AC1** The shared OSM perimeter stays within 0.50 m of the actual deck, Frost plinth and PAMM canopy rings. The civic ingest keeps the shared outline as context. The split follows the PAMM canopy and Frost site, with a walkable deck between them. The test checks the surface seen by LiDAR over each part, including overhead returns over the low shared plaza. Exterior steps descend outside the outline.
- **AC2** The grass bake uses OSM w319426549 and dog park w1161845310. The test checks both polygons in the shipped blockout and rejects the county parks file in the bake and park modules.
- **AC4** The three pins read Pérez Art Museum Miami, Frost Science and Maurice A. Ferré Park. Frost keeps its existing URL and full institutional name in the link list.
- **AC6** One Rapier character walks from Biscayne across the lawn, out to the baywalk, up the PAMM bay stair, along the terrace and onto the shared plaza. The test loads the shipped ground and museum collision mesh, then frees the zone and verifies zero zone meshes. A separate walk reaches Frost’s Vista.
- **AC7** The two museums use emissive surfaces. The captures reported zero light-key changes. Both night-notes fields are empty. The steady lighting is estimated, with no event colour cycle.
- **AC8** The mesh and collision inputs match all nine #1341 reference runs within 0.10 m at 869 stations spaced at most one metre apart. The concrete marine-growth band remains visible. The paving has a separate vertical face wherever it rises above the crest.
- **AC9** The unclassified 3.67 m campus roof dt-w1381279641 appears exactly once in the blockout. Station dt-w484587329 remains separate under #1473.

### Roof checks

Elevations in metres NAVD88. The test takes the actual base from the shipped DEM. The building’s LiDAR ground reference is 2.40 m. The shared base on the terrain is 2.046 m. The cover and equipment use the drawn design heights. The other measurements use the decimetre collision bake.

| OSM part | Surface above the mapped footprint | Reference | Built |
| --- | --- | ---: | ---: |
| w484587327 | PAMM gallery under the canopy | 23.40 | 23.25 |
| w316749780 | PAMM canopy | 23.43 | 23.25 |
| w484587328 | Shared footprint under Vista and bridges | 26.23 | 26.15 |
| w1381279642 | Frost cover crown | 29.02 | 29.15 |
| w484587351 | Exhibition wing rooftop equipment | 30.42 | 30.35 |
| w1381279640 | Frost core | 33.47 | 33.45 |
| w484587349 | Planetarium shell | 23.12 | 23.55 |

### Tests

- `miami-ground-shipped.test.ts` samples the reference polyline, rendered quads, paving edge and oriented physics pieces.
- `museum-park.test.ts`, `ferre-park.test.ts`, `place-list.test.ts` and `frost.test.ts` cover sources, labels, terrain, geometry and traversal.
- `pamm.test.ts`, `frost-lights.test.ts` and `entry-chunk.test.ts` cover garden and building geometry, emissive materials and lazy loading.

[Assumptions and source limits](../../approximations.md#museum-park-seawall-and-checks-2026-12-17-1475)

## Local production measurements

Chromium at 1280 × 720 with the game camera, Miami geometry and visible shaders built. Each row is a single frame after settling. The two required Low views are the Museum Park spawn and the west-facing Park West camera from #1480. Medium’s texture limit is 600 MB. With the cache disabled, the Medium default start transferred 13,098,974 bytes at the three-second post-join check. Assets and building kit were active.

PAMM and Frost share an opaque tile batch. The other two are Frost glass and the nearby garden cards. Together the three contain 30,753 triangles on Low, 41,525 Medium and 48,919 High. Ferré adds a walk mesh and rail mesh alongside the existing grass and tree batches. The linked images are selected checks from all four passes. The local capture retained the full set.

| View, tier, hour | Draws | Triangles | Textures MB | Light-key changes |
| --- | ---: | ---: | ---: | ---: |
| spawn-low-14 | 150 | 363,653 | 137.28 | 0 |
| parkwest-low-14 | 149 | 351,683 | 150.21 | 0 |
| seawall-low-14 | 105 | 269,077 | 155.80 | 0 |
| [stairs-low-14](bay/stairs-low-14.jpg) | 123 | 409,390 | 168.73 | 0 |
| [edge16-low-14](bay/edge16-low-14.jpg) | 124 | 322,228 | 168.73 | 0 |
| [edge19-low-14](bay/edge19-low-14.jpg) | 127 | 326,818 | 168.73 | 0 |
| pamm-low-14 | 147 | 431,333 | 168.73 | 0 |
| front-low-14 | 118 | 297,667 | 168.73 | 0 |
| lawn-low-14 | 140 | 311,200 | 168.73 | 0 |
| [wide-low-14](bay/wide-low-14.jpg) | 111 | 233,976 | 168.73 | 0 |
| frontage-low-14 | 124 | 349,364 | 168.73 | 0 |
| spawn-low-22 | 161 | 395,571 | 137.31 | 0 |
| parkwest-low-22 | 157 | 380,425 | 150.24 | 0 |
| seawall-low-22 | 114 | 294,251 | 155.84 | 0 |
| stairs-low-22 | 132 | 434,526 | 168.77 | 0 |
| pamm-low-22 | 157 | 459,745 | 168.77 | 0 |
| front-low-22 | 130 | 344,500 | 168.77 | 0 |
| [lawn-low-22](bay/lawn-low-22.jpg) | 152 | 355,913 | 168.77 | 0 |
| wide-low-22 | 123 | 269,304 | 168.77 | 0 |
| frontage-low-22 | 135 | 380,166 | 168.77 | 0 |
| spawn-medium-14 | 258 | 872,955 | 466.39 | 0 |
| parkwest-medium-14 | 275 | 928,856 | 482.12 | 0 |
| seawall-medium-14 | 200 | 852,924 | 485.62 | 0 |
| stairs-medium-14 | 263 | 1,152,893 | 538.13 | 0 |
| edge16-medium-14 | 230 | 1,075,786 | 538.13 | 0 |
| edge19-medium-14 | 238 | 1,046,281 | 538.13 | 0 |
| [pamm-medium-14](bay/pamm-medium-14.jpg) | 295 | 1,054,594 | 538.13 | 0 |
| [front-medium-14](bay/front-medium-14.jpg) | 172 | 977,969 | 538.13 | 0 |
| lawn-medium-14 | 241 | 765,900 | 538.13 | 0 |
| wide-medium-14 | 302 | 1,516,290 | 538.13 | 0 |
| frontage-medium-14 | 213 | 995,459 | 538.13 | 0 |
| [detail-medium-14](bay/detail-medium-14.jpg) | 209 | 920,261 | 539.53 | 0 |
| [side2-medium-14](bay/side2-medium-14.jpg) | 296 | 1,263,726 | 539.53 | 0 |
| [gallery-medium-14](bay/gallery-medium-14.jpg) | 226 | 830,386 | 539.53 | 0 |
| [road2-medium-14](bay/road2-medium-14.jpg) | 161 | 912,886 | 539.53 | 0 |
| [lens-medium-14](bay/lens-medium-14.jpg) | 178 | 460,894 | 539.53 | 0 |
| [bow-medium-14](bay/bow-medium-14.jpg) | 185 | 739,106 | 539.53 | 0 |
| spawn-medium-22 | 270 | 909,435 | 454.29 | 0 |
| parkwest-medium-22 | 288 | 981,665 | 470.01 | 0 |
| [seawall-medium-22](bay/seawall-medium-22.jpg) | 373 | 1,516,566 | 473.52 | 0 |
| stairs-medium-22 | 274 | 1,179,177 | 526.02 | 0 |
| [night-medium-22](bay/night-medium-22.jpg) | 303 | 1,021,138 | 526.02 | 0 |
| front-medium-22 | 188 | 1,030,324 | 526.02 | 0 |
| lawn-medium-22 | 255 | 816,007 | 526.02 | 0 |
| wide-medium-22 | 198 | 882,281 | 526.02 | 0 |
| frontage-medium-22 | 226 | 1,027,863 | 526.02 | 0 |
| [globe-medium-22](bay/globe-medium-22.jpg) | 224 | 1,164,090 | 526.02 | 0 |
