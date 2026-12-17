# Miami planting and paving · [#2024](https://github.com/BigOleHealz/Video-Game/issues/2024)

## Run the check

From a frozen workspace install, run `pnpm miami:pavement /tmp/miami-planting.json`. Rebuild the source data first if changing the placement inputs (`pnpm miami:trees`, `pnpm miami:furniture`, `pnpm miami:hash`). The check builds and decodes each district's MIAT records locally and does not require a running game. Without the file argument it prints the report.

Use `jq '.candidates[] | select(.priority == "junction" or .priority == "line")' /tmp/miami-planting.json` to start with overlaps and trunks within 60 cm of a walking axis. Each result has world X and Z, an in-game link, the source, species, collision flag, Low visibility, and the affected surfaces. Use the same query on a local build to see unpublished changes. Path and sidewalk numbers index that build's blockout. A nearby OSM name or way ID is a hint from the longest segment, independent of the hit test.

The check uses the rounded, tile-sorted records after Lincoln Road moves, Bayfront exclusions and Low clump selection. It intersects each root with the curved ribbon triangles on every arm, both mitred sidewalks where present including the asymmetric Ocean Drive kerbs and parking tapers, Ferré Park's walks, the Baywalk and ramp cut, Pepper Fountain apron, Bayside boardwalk, Bayfront's pedestrian polygons with 18 lawn openings, Lincoln Road and Española Way. The additional fringe covers a trunk radius around both the gameplay pivot and the estimated model base (reported as `root`), or 1 m for sea grape. This uses the lower 30 cm of each shipped model with its yaw and scale. Individual palm lean, canopy reach and perspective still require visual inspection. The check recognises Lincoln planters, the green fill in Brickell's avenue beds, and individual wells. A well still reports overlapping path arms.

These are plan-view screens of planting locations. Resolve a hit in the game to distinguish a road-edge planting strip from a blocked approach. The screen does not simulate leaves, infer heights or mark every unpaved gap as lawn. The grade check belongs to [#2021](https://github.com/BigOleHealz/Video-Game/issues/2021).

## Controls

Copy `packages/client/src/miami/pavement-audit.ts`, its neighbour `tree-wells.ts`, and `packages/shared/src/world/miami/tree-root.ts` to the same paths in a clean export of `1565f3c71`. With that revision's dependencies installed, run `pnpm --filter @game/miami exec tsx ../../packages/client/src/miami/pavement-audit.ts /tmp/positive.json`. The four control locations were checked on the old data and against main. Repaired paths and trees from the three earlier PRs remain in place.

| Report | What the old build reported | Main and this change |
| --- | --- | --- |
| [#2020](https://github.com/BigOleHealz/Video-Game/issues/2020) | Six park trees inside r10091151 in the southwest plaza, including [−998.98, −8274.07](https://goytheftauto.live/?at=-998.98,-8274.07&quality=medium&time=14) | Clear after [#2047](https://github.com/BigOleHealz/Video-Game/pull/2047) |
| [#2022](https://github.com/BigOleHealz/Video-Game/issues/2022) | Mapped royal palm at [−1135.73, −9251.39](https://goytheftauto.live/?at=-1135.73,-9251.39&quality=medium&time=14) inside the custom connector | Retained beside the walk after [#2045](https://github.com/BigOleHealz/Video-Game/pull/2045) |
| [#2023](https://github.com/BigOleHealz/Video-Game/issues/2023) | Generated palms at [4308.44, −7183.35](https://goytheftauto.live/?at=4308.44,-7183.35&quality=medium&time=14) on 9215 and 9574, and [4586.36, −7055.61](https://goytheftauto.live/?at=4586.36,-7055.61&quality=medium&time=14) on 9274 and 9846 | All four arms clear after [#2050](https://github.com/BigOleHealz/Video-Game/pull/2050) |

## District handoff

Against `2655d5941`, the check reports 2,050 path or plaza centres, down from 3,088. It also reports 752 fringe hits and 10,224 sidewalk-only positions including the sidewalks added in [#2053](https://github.com/BigOleHealz/Video-Game/pull/2053). A positive screen is a review prompt. Many are kerbside fixture rows, mapped plantings or grade-separated surfaces. A centre on a path or plaza takes precedence over a fringe hit, then over a sidewalk-only hit. The shared mainland category covers tiles with no finer district assignment. The islands chunk contains one South Pointe boundary tile. Unreviewed candidates remain available in the JSON. These results feed [#1327](https://github.com/BigOleHealz/Video-Game/issues/1327) and leave the separate owner reviews open.

| Streaming district or subdivision | Visible | Beds | Path or plaza centres, before → after | Fringe | Sidewalk only |
| --- | ---: | ---: | ---: | ---: | ---: |
| Brickell | 11,229 | 213 | 844 → 695 | 229 | 3,515 |
| Downtown | 9,957 | 268 | 1,008 → 705 | 336 | 4,315 |
| Shared mainland | 511 | 44 | 83 → 10 | 7 | 3 |
| South Beach | 11,410 | 590 | 1,152 → 640 | 180 | 2,372 |
| Islands | 5,392 | 1 | 1 → 0 | 0 | 0 |
| Crossings | 1,001 | 0 | 0 → 0 | 0 | 19 |

| Review | Confirmed in the game and disposition |
| --- | --- |
| [#1546](https://github.com/BigOleHealz/Video-Game/issues/1546) Downtown | Moved generated trees off broad tile [west of Pepper Fountain](https://goytheftauto.live/?at=-901,-8130&quality=medium&time=14) and into available lawn. Replanted the waterfront hedge inland at the [Ferré turn](https://goytheftauto.live/?at=-865.3,-9235&quality=medium&time=14) and cleared the museum approach. Retained the surveyed rows on the [raised Baywalk](https://goytheftauto.live/?at=-820,-8265&quality=medium&time=14), [Bayfront frontage](https://goytheftauto.live/?at=-1041,-8097&quality=medium&time=14) and [arena walk](https://goytheftauto.live/?at=-1228,-8859&quality=medium&time=14) in wells. The [Bayside](https://goytheftauto.live/?at=-1056,-8472&quality=medium&time=14) oak is at the kerb, clear of the through route. No boardwalk centre hit. |
| [#1546](https://github.com/BigOleHealz/Video-Game/issues/1546) Downtown intersections | Shifted generated trunks away from crossing arms at the [World Promenade](https://goytheftauto.live/?at=-1489,-9067&quality=medium&time=14) and [4th Street](https://goytheftauto.live/?at=-1367,-8542&quality=medium&time=14). Cleared the narrow [Riverwalk](https://goytheftauto.live/?at=-1640,-7672&quality=medium&time=14) row, retaining the north bank fixture exclusions. |
| [#1545](https://github.com/BigOleHealz/Video-Game/issues/1545) Brickell | Moved the north [Brickell Key](https://goytheftauto.live/?at=-646,-7589&quality=medium&time=14) row off the 2.5 m walking line. Added wells where the tile continues, including the [wider approach](https://goytheftauto.live/?at=-719,-7246&quality=medium&time=14) and [Riverwalk terrace](https://goytheftauto.live/?at=-1550,-7590&quality=medium&time=14). The avenue's median and existing green beds are intentional. The [solid avenue corner](https://goytheftauto.live/?at=-1475,-6887&quality=medium&time=14) remains linked to [#2030](https://github.com/BigOleHealz/Video-Game/pull/2030) and the avenue review. |
| [#1544](https://github.com/BigOleHealz/Video-Game/issues/1544) West South Beach and South Pointe | Cleared further crossings on the [park walk](https://goytheftauto.live/?at=4331,-7175&quality=medium&time=14), [South of Fifth Boardwalk](https://goytheftauto.live/?at=4580,-7125&quality=medium&time=14), [Sandwalk](https://goytheftauto.live/?at=4612,-8105&quality=medium&time=14) and [marina](https://goytheftauto.live/?at=3760,-7718&quality=medium&time=14). The [Flamingo Park edge](https://goytheftauto.live/?at=4040,-8997&quality=medium&time=14) and [west approach](https://goytheftauto.live/?at=3715,-9347&quality=medium&time=14) samples are street-edge oaks, outside the lawn route. Street ends remain with [#1220](https://github.com/BigOleHealz/Video-Game/issues/1220). |
| [#1543](https://github.com/BigOleHealz/Video-Game/issues/1543) Collins to Washington | Added planting space along [Lincoln Road](https://goytheftauto.live/?at=4193,-9954&quality=medium&time=14) and [Española Way](https://goytheftauto.live/?at=4426,-9544&quality=medium&time=14). Kept Lincoln's raised beds and post-decode moves. The [Euclid](https://goytheftauto.live/?at=4133,-9947&quality=medium&time=14) corner is a wide paved crossing with café furniture and a free through route. Seated the mapped [5th Street storefront](https://goytheftauto.live/?at=4466,-8192&quality=medium&time=14) palms on the existing tile. No edits to the street ends in [#2053](https://github.com/BigOleHealz/Video-Game/pull/2053). |
| [#1542](https://github.com/BigOleHealz/Video-Game/issues/1542) Ocean Drive and Lummus | Mapped trunks through the tile in the [Beachwalk row](https://goytheftauto.live/?at=4850,-9649&quality=medium&time=14) are tracked here with the local palm belt in [#1277](https://github.com/BigOleHealz/Video-Game/issues/1277) and the foreshore work in [#2052](https://github.com/BigOleHealz/Video-Game/pull/2052). The Lummus plantings and street-end geometry are unchanged here. |
| [#1547](https://github.com/BigOleHealz/Video-Game/issues/1547) Islands and causeways · [#1549](https://github.com/BigOleHealz/Video-Game/issues/1549) PortMiami | The island and crossing chunks have no outstanding path or plaza centre hits. Screening covered the loaded table records, including the mainland-side kerb rows. No individual PortMiami or island acceptance walk is claimed. |
| [#1548](https://github.com/BigOleHealz/Video-Game/issues/1548) Night | Matched views below at 22:00 on Low and Medium. The time-of-day control changes the client view. No lights or performance budgets changed. |

## Evidence

The integrated source preserved the 39,523 records, with 23 pre-existing decorative omissions at Bayfront. All 3,475 mapped records, 15,709 solid records and 2,595 Lummus records matched main. The 259 changed positions comprised 190 street trees, 41 park trees, 27 hedges and one yard planting. No changed planting triggered the centre or edge screens. The mix changed by two fewer royals, one additional coconut and one ornamental. Regenerating the furniture poses fitted one extra bin.

On `9b3014127`, the locally connected player walked 69.7 m across the Bayfront plaza, the Ferré turn, Brickell Key, the South of Fifth fork and the Lincoln Road shopfront. Forward input reached all ten targets on Medium after the camera override was cleared. The 1,140 samples showed no loading holds. Maximum difference between feet and player height was 3.2 cm. Across the ten Low comparison frames the peaks were 177 draws and 434,196 triangles. These are observations from the captured views, separate from the production performance tests.

The placement check is offline. Wells use the existing near-tree selection and a small projected batch on the raised walk. No extra colliders or textures. Ground wells have an octagonal soil and rim mesh cut to the ground, lifted above paving by a few centimetres, with a short skirt where the neighbouring course is lower. No budget changes.

The following frames are local WebGL game captures at the same camera position, 1152 × 648 with the HUD hidden. The five full comparisons use main at `1f0f3ab65` before the repair. The updated views also include the intervening sidewalk work from [#2048](https://github.com/BigOleHealz/Video-Game/pull/2048). Moving traffic, daylight shadows and water can vary.

### Bayfront Park

The coconut near the fountain moves off the tile and the lawn stays planted.

| View | Before | After |
| --- | --- | --- |
| Medium 14:00 | ![Bayfront Park before medium 14](before/fountain-medium-14.jpg) | ![Bayfront Park after medium 14](after/fountain-medium-14.jpg) |
| Medium 22:00 | ![Bayfront Park before medium 22](before/fountain-medium-22.jpg) | ![Bayfront Park after medium 22](after/fountain-medium-22.jpg) |
| Low 14:00 | ![Bayfront Park before low 14](before/fountain-low-14.jpg) | ![Bayfront Park after low 14](after/fountain-low-14.jpg) |
| Low 22:00 | ![Bayfront Park before low 22](before/fountain-low-22.jpg) | ![Bayfront Park after low 22](after/fountain-low-22.jpg) |

### Maurice A. Ferré Park

The hedge moves inland and opens the bend inside the rail.

| View | Before | After |
| --- | --- | --- |
| Medium 14:00 | ![Maurice A. Ferré Park before medium 14](before/ferre-medium-14.jpg) | ![Maurice A. Ferré Park after medium 14](after/ferre-medium-14.jpg) |
| Medium 22:00 | ![Maurice A. Ferré Park before medium 22](before/ferre-medium-22.jpg) | ![Maurice A. Ferré Park after medium 22](after/ferre-medium-22.jpg) |
| Low 14:00 | ![Maurice A. Ferré Park before low 14](before/ferre-low-14.jpg) | ![Maurice A. Ferré Park after low 14](after/ferre-low-14.jpg) |
| Low 22:00 | ![Maurice A. Ferré Park before low 22](before/ferre-low-22.jpg) | ![Maurice A. Ferré Park after low 22](after/ferre-low-22.jpg) |

### Brickell Key

The ornamental tree moves beside the walking line and has its own soil inset.

| View | Before | After |
| --- | --- | --- |
| Medium 14:00 | ![Brickell Key before medium 14](before/key-medium-14.jpg) | ![Brickell Key after medium 14](after/key-medium-14.jpg) |
| Medium 22:00 | ![Brickell Key before medium 22](before/key-medium-22.jpg) | ![Brickell Key after medium 22](after/key-medium-22.jpg) |
| Low 14:00 | ![Brickell Key before low 14](before/key-low-14.jpg) | ![Brickell Key after low 14](after/key-low-14.jpg) |
| Low 22:00 | ![Brickell Key before low 22](before/key-low-22.jpg) | ![Brickell Key after low 22](after/key-low-22.jpg) |

### South of Fifth Boardwalk

The tree at the fork moves onto grass, clear of both arms.

| View | Before | After |
| --- | --- | --- |
| Medium 14:00 | ![South of Fifth Boardwalk before medium 14](before/board-medium-14.jpg) | ![South of Fifth Boardwalk after medium 14](after/board-medium-14.jpg) |
| Medium 22:00 | ![South of Fifth Boardwalk before medium 22](before/board-medium-22.jpg) | ![South of Fifth Boardwalk after medium 22](after/board-medium-22.jpg) |
| Low 14:00 | ![South of Fifth Boardwalk before low 14](before/board-low-14.jpg) | ![South of Fifth Boardwalk after low 14](after/board-low-14.jpg) |
| Low 22:00 | ![South of Fifth Boardwalk before low 22](before/board-low-22.jpg) | ![South of Fifth Boardwalk after low 22](after/board-low-22.jpg) |

### Lincoln Road

The shopfront palms gain wells. The raised garden island stays in place.

| View | Before | After |
| --- | --- | --- |
| Medium 14:00 | ![Lincoln Road before medium 14](before/lincoln-medium-14.jpg) | ![Lincoln Road after medium 14](after/lincoln-medium-14.jpg) |
| Medium 22:00 | ![Lincoln Road before medium 22](before/lincoln-medium-22.jpg) | ![Lincoln Road after medium 22](after/lincoln-medium-22.jpg) |
| Low 14:00 | ![Lincoln Road before low 14](before/lincoln-low-14.jpg) | ![Lincoln Road after low 14](after/lincoln-low-14.jpg) |
| Low 22:00 | ![Lincoln Road before low 22](before/lincoln-low-22.jpg) | ![Lincoln Road after low 22](after/lincoln-low-22.jpg) |

### Additional views on Medium at 14:00

The paired frontage, Española, 5th Street and 4th Street views isolate the subsequent planting wells and moves on the integrated sidewalk build. The other four pairs start at the original baseline.

| Location | Before | After |
| --- | --- | --- |
| Raised Baywalk | ![Raised Baywalk before](before/baywalk-medium-14.jpg) | ![Raised Baywalk after](after/baywalk-medium-14.jpg) |
| Bayfront frontage | ![Bayfront frontage before](before/baytrees-medium-14.jpg) | ![Bayfront frontage after](after/baytrees-medium-14.jpg) |
| Riverwalk | ![Riverwalk before](before/river-medium-14.jpg) | ![Riverwalk after](after/river-medium-14.jpg) |
| Española Way | ![Española Way before](before/espal-medium-14.jpg) | ![Española Way after](after/espal-medium-14.jpg) |
| 5th Street | ![5th Street before](before/fifth-medium-14.jpg) | ![5th Street after](after/fifth-medium-14.jpg) |
| World Promenade | ![World Promenade before](before/promenade-medium-14.jpg) | ![World Promenade after](after/promenade-medium-14.jpg) |
| Miami Beach Marina | ![Miami Beach Marina before](before/marina-medium-14.jpg) | ![Miami Beach Marina after](after/marina-medium-14.jpg) |
| 4th Street | ![4th Street before](before/fourth-medium-14.jpg) | ![4th Street after](after/fourth-medium-14.jpg) |
