# Ocean Drive after dark

[Issue #2080](https://github.com/BigOleHealz/Video-Game/issues/2080) covers 23 landmarks and 34 smaller fronts between 5th and 15th. The second pass adds colored light on the plaster, under the ledges and across the parking lane. Blue-white bulbs wrap the street palms. The sign artwork, unlit rooms and global exposure, bloom and sky settings stay the same.

## Sidewalk glow

The same view looking south past the Boulevarde at 22:00 on Medium. The added pool carries each hotel's color under the café tables and into the parking lane. These review captures use the same fixed camera with traffic and pedestrians disabled.

| Before | Soft glow |
| --- | --- |
| ![Original parking-lane light](sidewalk-before.webp) | ![Light spreading under the café tables and into the parking lane](sidewalk-after.webp) |

## Revised lighting at 22:00

Each pair shows the [previous draft](https://github.com/BigOleHealz/Video-Game/commit/bb944122953fbe3b69b8e64025e36d297dadc47a) on the left and the revision on the right. Open an image to inspect the lettering. The first row uses a player spawn with the HUD on in WebGL2. The other pairs use fixed WebGPU cameras in the game. Traffic and pedestrians were disabled. Avatars, clouds and passing effects can vary between runs.

| View | Medium with bloom | Low without bloom |
| --- | --- | --- |
| Coloni player view | ![Coloni player view on medium, previous and revised](glow/gameplay-medium.webp) | ![Coloni player view on low, previous and revised](glow/gameplay-low.webp) |
| Coloni and Boulevarde from the park | ![Coloni and Boulevarde from the park on medium, previous and revised](glow/strip-medium-22.webp) | ![Coloni and Boulevarde from the park on low, previous and revised](glow/strip-low-22.webp) |
| Looking south by Wet Wally’s | ![Looking south by Wet Wally’s on medium, previous and revised](glow/south-medium-22.webp) | ![Looking south by Wet Wally’s on low, previous and revised](glow/south-low-22.webp) |
| Parking lane and café terrace | ![Parking lane and café terrace on medium, previous and revised](glow/avenue-medium-22.webp) | ![Parking lane and café terrace on low, previous and revised](glow/avenue-low-22.webp) |
| 10th Street from Lummus Park | ![10th Street from Lummus Park on medium, previous and revised](glow/night-medium-22.webp) | ![10th Street from Lummus Park on low, previous and revised](glow/night-low-22.webp) |
| Coloni canopy and ledges | ![Coloni canopy and ledges on medium, previous and revised](glow/coloni-medium-22.webp) | ![Coloni canopy and ledges on low, previous and revised](glow/coloni-low-22.webp) |
| Breakwaiter | ![Breakwaiter on medium, previous and revised](glow/fin-medium-22.webp) | ![Breakwaiter on low, previous and revised](glow/fin-low-22.webp) |
| Winter Heaven | ![Winter Heaven on medium, previous and revised](glow/north-medium-22.webp) | ![Winter Heaven on low, previous and revised](glow/north-low-22.webp) |
| Control on Collins Avenue | ![Control on Collins Avenue on medium, previous and revised](glow/collins-medium-22.webp) | ![Control on Collins Avenue on low, previous and revised](glow/collins-low-22.webp) |

The 14:00 Medium controls show [Coloni](glow/coloni-medium-14.webp), [Breakwaiter](glow/fin-medium-14.webp) and [Winter Heaven](glow/north-medium-14.webp). Daytime paint and window placement are unchanged.

## Cost of the revised lighting

Each entry shows draw calls and triangles for a whole frame, previous → revised. Every pair used the same camera, hour, tier and exposure. Night exposure was 1.15 and afternoon exposure was 0.75. All captured views reported zero light-key changes and zero façade errors.

| WebGPU at 22:00 | Low | Medium |
| --- | ---: | ---: |
| Coloni and Boulevarde | 166 / 536,733 → 167 / 538,018 | 297 / 1,187,705 → 301 / 1,189,062 |
| 10th Street | 207 / 703,496 → 208 / 705,666 | 409 / 1,731,074 → 413 / 1,733,517 |
| Coloni | 158 / 497,546 → 159 / 498,735 | 296 / 1,079,781 → 299 / 1,081,038 |
| Breakwaiter | 178 / 574,418 → 179 / 575,643 | 330 / 1,276,555 → 331 / 1,277,780 |
| Winter Heaven | 172 / 506,627 → 173 / 507,724 | 287 / 1,104,079 → 288 / 1,105,176 |

A separate WebGL2 camera sweep sampled the same 420 positions looking diagonally toward the hotels from 15th to 5th. This measures geometry along a moving view. The earlier sedan checks below cover the first draft.

| Sweep | Peak draws | Peak triangles | Samples over triangle target | Light-key changes |
| --- | ---: | ---: | ---: | ---: |
| Low previous | 235 | 872,512 | 95 / 420 | 0 |
| Low revised | 233 | 872,263 | 95 / 420 | 0 |
| Medium previous | 559 | 2,542,088 | 0 / 420 | 0 |
| Medium revised | 523 | 2,368,492 | 0 / 420 | 0 |

Low still exceeds the [800,000-triangle target](../../../PLAN.md#budgets) near the northern hotels. Both versions exceeded it in 95 samples. Counts vary with streaming and ambient activity. These are scene totals, so the lower peaks do not establish a performance improvement. The new bulbs share one instanced draw for visible street palms at night, with 16 triangles per trunk. The ledge highlights and ground projections share the existing halo batches.

---

## First draft and baseline

This section records the original baseline and the first draft at bb9441229. The first draft raised night emission to 2.5× for the tubes and letters, 2.25× for the halos and 1.85× for the wall wash. The [original palette review](../1239/README.md) covers the sign and paint colors.

Open any image for the full 1280 × 720 frame. The gameplay pairs use fresh local starts with the same place, camera preset, quality and time. Player models, poses and ambient activity can vary. A streetlamp crosses the Winter Heaven name in both versions. The additional views use fixed cameras with the HUD hidden.

## Gameplay at 22:00

| View | Before | After |
| --- | --- | --- |
| 10th Street from Lummus Park · Low | ![10th Street from Lummus Park · Low before](ocean-drive-night-low-22-before.webp) | ![10th Street from Lummus Park · Low after](ocean-drive-night-low-22-after.webp) |
| 10th Street from Lummus Park · Medium | ![10th Street from Lummus Park · Medium before](ocean-drive-night-medium-22-before.webp) | ![10th Street from Lummus Park · Medium after](ocean-drive-night-medium-22-after.webp) |
| Coloni · Low | ![Coloni · Low before](coloni-low-22-before.webp) | ![Coloni · Low after](coloni-low-22-after.webp) |
| Coloni · Medium | ![Coloni · Medium before](coloni-medium-22-before.webp) | ![Coloni · Medium after](coloni-medium-22-after.webp) |
| Breakwaiter · Low | ![Breakwaiter · Low before](breakwaiter-low-22-before.webp) | ![Breakwaiter · Low after](breakwaiter-low-22-after.webp) |
| Breakwaiter · Medium | ![Breakwaiter · Medium before](breakwaiter-medium-22-before.webp) | ![Breakwaiter · Medium after](breakwaiter-medium-22-after.webp) |
| Winter Heaven · Low | ![Winter Heaven · Low before](winter-heaven-low-22-before.webp) | ![Winter Heaven · Low after](winter-heaven-low-22-after.webp) |
| Winter Heaven · Medium | ![Winter Heaven · Medium before](winter-heaven-medium-22-before.webp) | ![Winter Heaven · Medium after](winter-heaven-medium-22-after.webp) |

## Daylight and Collins Avenue

| View | Before | After |
| --- | --- | --- |
| Delayno on Collins Avenue · Low | ![Delayno on Collins Avenue · Low before](delano-low-22-before.webp) | ![Delayno on Collins Avenue · Low after](delano-low-22-after.webp) |
| Delayno on Collins Avenue · Medium | ![Delayno on Collins Avenue · Medium before](delano-medium-22-before.webp) | ![Delayno on Collins Avenue · Medium after](delano-medium-22-after.webp) |
| Coloni at 14:00 · Low | ![Coloni at 14:00 · Low before](coloni-low-14-before.webp) | ![Coloni at 14:00 · Low after](coloni-low-14-after.webp) |
| Coloni at 14:00 · Medium | ![Coloni at 14:00 · Medium before](coloni-medium-14-before.webp) | ![Coloni at 14:00 · Medium after](coloni-medium-14-after.webp) |

## A closer look at 22:00

| View | Before | After |
| --- | --- | --- |
| Coloni from the curb · Low | ![Coloni from the curb · Low before](coloni-front-low-22-before.webp) | ![Coloni from the curb · Low after](coloni-front-low-22-after.webp) |
| Coloni from the curb · Medium | ![Coloni from the curb · Medium before](coloni-front-medium-22-before.webp) | ![Coloni from the curb · Medium after](coloni-front-medium-22-after.webp) |
| Breakwaiter from the sidewalk · Low | ![Breakwaiter from the sidewalk · Low before](breakwaiter-sidewalk-low-22-before.webp) | ![Breakwaiter from the sidewalk · Low after](breakwaiter-sidewalk-low-22-after.webp) |
| Breakwaiter from the sidewalk · Medium | ![Breakwaiter from the sidewalk · Medium before](breakwaiter-sidewalk-medium-22-before.webp) | ![Breakwaiter from the sidewalk · Medium after](breakwaiter-sidewalk-medium-22-after.webp) |
| Wet Wally’s and the smaller fronts · Low | ![Wet Wally’s and the smaller fronts · Low before](small-low-22-before.webp) | ![Wet Wally’s and the smaller fronts · Low after](small-low-22-after.webp) |
| Wet Wally’s and the smaller fronts · Medium | ![Wet Wally’s and the smaller fronts · Medium before](small-medium-22-before.webp) | ![Wet Wally’s and the smaller fronts · Medium after](small-medium-22-after.webp) |
| South from Lummus Park · Low | ![South from Lummus Park · Low before](park-south-low-22-before.webp) | ![South from Lummus Park · Low after](park-south-low-22-after.webp) |
| South from Lummus Park · Medium | ![South from Lummus Park · Medium before](park-south-medium-22-before.webp) | ![South from Lummus Park · Medium after](park-south-medium-22-after.webp) |

## Frame counts

Each cell gives peak draw calls / triangles across at least 1.5 seconds of complete gameplay frames. These are whole-scene samples with live characters. Every capture loaded 85 South Beach facades with no reported errors and zero changes to `__game.lightKeyChanges`. Camera positions within each arrival pair differed by at most 9 mm. Exposure was 1.15 at night and 0.75 at 14:00 on both tiers.

| Arrival | Before | After |
| --- | ---: | ---: |
| 10th Street from Lummus Park · Low | 193 / 687,425 | 193 / 688,124 |
| 10th Street from Lummus Park · Medium | 390 / 1,724,350 | 390 / 1,722,686 |
| Coloni · Low | 173 / 535,401 | 173 / 536,148 |
| Coloni · Medium | 329 / 1,231,676 | 327 / 1,228,448 |
| Breakwaiter · Low | 197 / 628,128 | 197 / 628,128 |
| Breakwaiter · Medium | 369 / 1,481,328 | 372 / 1,480,778 |
| Winter Heaven · Low | 178 / 513,303 | 179 / 514,008 |
| Winter Heaven · Medium | 321 / 1,219,355 | 322 / 1,219,917 |
| Delayno on Collins Avenue · Low | 86 / 281,093 | 86 / 279,565 |
| Delayno on Collins Avenue · Medium | 149 / 769,409 | 150 / 770,439 |
| Coloni at 14:00 · Low | 166 / 515,331 | 167 / 515,169 |
| Coloni at 14:00 · Medium | 316 / 1,171,056 | 309 / 1,161,300 |

## Route check

The sedan followed Ocean Drive south from 15th to the turn at 5th at 22:00, with the chase camera turned toward the hotels. The local test used steering and throttle inputs with a car placed at the start and ambient traffic and pedestrians disabled. The long passes covered all the hotel fronts but the automated driver caught the curb in the last bend. A separate overlapping run of the final 50 m reached 5th on each tier. The table combines all three long passes and turn attempts on each updated tier, and one long baseline run on Low.

| Run | Samples | Peak draws | Peak triangles | Light-key changes |
| --- | ---: | ---: | ---: | ---: |
| Low before | 1,091 | 243 | 848,560 | 0 |
| Low after | 3,397 | 241 | 854,595 | 0 |
| Medium after | 3,541 | 497 | 2,180,212 | 0 |

All four standard views fit the [draw and triangle targets](../../../PLAN.md#budgets) on both tiers. A moving Low camera looking diagonally along the block went over 800,000 triangles between 12th and 13th even before the change. The first Low pass after the change peaked at 846,855 triangles. The table includes the higher peak from a repeat nearer 14th. Peaks come from different frames and report whole-scene geometry, without measuring frame time.

These additional frames show the southbound approach to the Coloni at about 32 mph. Both show the updated lighting.

| Low | Medium |
| --- | --- |
| ![Low moving south](drive-low.webp) | ![Medium moving south](drive-medium.webp) |

## Brightness checks

The brighter letters still read blue, and the amber ledges stay separate. The table gives the average luma of the brightest tenth of each rectangle in the original PNG frames, rounded on a 0–255 scale. Rectangles use left, top, width and height in pixels. The calculation uses 0.2126 R + 0.7152 G + 0.0722 B on the displayed RGB values.

| Sample | Rectangle | Low before → after | Medium before → after |
| --- | --- | ---: | ---: |
| Coloni blade | 615, 102, 23, 160 | 178 → 210 | 171 → 204 |
| HOTEL canopy | 581, 275, 84, 21 | 187 → 216 | 185 → 215 |
| Breakwaiter ledge | 724, 279, 95, 6 | 218 → 238 | 202 → 228 |
| Collins entrance | 346, 80, 90, 120 | 122 → 122 | 122 → 122 |
| Coloni blade at 14:00 | 616, 100, 23, 160 | 197 → 197 | 193 → 192 |

## How to compare

The baseline uses [98ba0a66b](https://github.com/BigOleHealz/Video-Game/commit/98ba0a66b). The lighting changes sit on [5eb28e81e](https://github.com/BigOleHealz/Video-Game/commit/5eb28e81e), which also includes an unrelated F-35B cockpit update. Captures used local Chrome with WebGL 2 on Metal. Low has no bloom. Medium uses its normal bloom.

Run `pnpm assets` and `pnpm dev`, then open [the 10th Street start](http://localhost:5173/?at=ocean-drive-night&quality=low&time=22&webgl). Change `at` to `coloni`, `breakwaiter`, `winter-heaven` or `delano`. Repeat with `quality=medium` and use `time=14` for the daylight check.

Building each South Beach record with the gain enabled and disabled produced identical positions, indices, normals, UVs and glass data on both tiers. The full inventory had 722,559 triangles before culling in either case. All 28 records outside the west-side list kept their builder data, including the Collins hotels and the Deco Welcome Center in the park.
