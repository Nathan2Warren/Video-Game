# Miami River sail tower · review #1973

[Start on the quay](https://goytheftauto.live/?at=-1205.3,-7669.9,-0.87598) and look up. This location also works on the deployed build, which shows the current production tower until release. In the branch build the player joined at world coordinates (−1205.30, 1.48, −7669.90), facing the lobby. The nearest palm and lamp are visible in the [normal arrival](arrival-low-14.png).

## Silvered windows and balcony rails

| [Original](river-before.png) | [Silvered](river-medium-14.png) |
| --- | --- |
| ![Original glass across the river](river-before.png) | ![Silvered glass across the river](river-medium-14.png) |

From the river, deeper blue glass wraps the upper floors and silver reflections run down the curved lower facade. The two Medium captures share the same 14:00 camera. Weather and activity vary between sessions. The [close view](glass-medium-14.png) shows how the image bends around the shaft and varies from pane to pane. The glass reflects a simplified sky, shoreline and water. Individual buildings and traffic in the game are not sampled. The added reflection fades out by [22:00](river-medium-22.png).

## What to compare

- The [December river photograph](https://commons.wikimedia.org/wiki/File:Aston_Martin_Residences_Downtown_Miami_31_December_2023.jpg) shows the cut on the left, leaning frame and shallow steps to the round roof feature. Compare the [river elevation](river-medium-14.png) and [phone view](phone-low-14.png). The game crown reads rounder. The photographed face is narrower from this angle.
- Compare the [October upward view](https://commons.wikimedia.org/wiki/File:Aston_Martin_Residences_Construction_-_Downtown_Miami_FL,_Oct_2023_-_1.jpg) and [opposite bank](https://commons.wikimedia.org/wiki/File:Aston_Martin_Residences_Construction_-_Downtown_Miami_FL,_Oct_2023_-_2.jpg) with the [quay](quay-medium-14.png) and [Brickell](across-medium-14.png). The near view shows the balcony returns, undulating edges and horizontal louvers. It clips part of the roof. The Brickell view shows the whole crown.
- The [aerial](air-medium-14.png) and [upper deck](terrace-medium-14.png) show the pool, four small shades, frame and roof canopy. The [east end](nose-medium-14.png) shows how thin the building becomes. The [bay view](bay-medium-14.png) checks the upper profile beyond the nearby detail range. Intervening towers obscure the lower floors.
- [Beyond the Low far plane](horizon-low-14.png), [moving toward the tower](transition-low-14.png) and [inside the skyline](bay-low-14.png) are discrete samples of the transition.

All three comparison photographs are by Phillip Pessar, 2023, [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/). They were scaled to fit. The photos and comparison sheets stay outside Git. The [reference notes](../../sail-tower-spec.md#1-what-the-photographs-decide) include the additional bay and aerial sources.

## In-game evidence

[Low and full-size captures](https://github.com/BigOleHealz/Video-Game/actions/runs/49699290918) on [49c5da319](https://github.com/BigOleHealz/Video-Game/tree/49c5da319c63a0a97bb85362043502d7484adaf4) and the [Medium run](https://github.com/BigOleHealz/Video-Game/actions/runs/49704265360) on [0489efb42](https://github.com/BigOleHealz/Video-Game/tree/0489efb4213a9291d16fc6b793cf21a264da5ad7) ran the real client and server in headless Chromium using WebGL. The first run supplied all Low frames and the Medium daytime river and close glass views. Its Medium session then lost its connection. The other Medium shots use a smaller viewport at the same aspect ratio. The sail code is identical across the two runs. The artifacts contain original PNGs, measurements and credited comparison sheets from `/mnt/project-files/miami-island/aston-martin/`. The [baseline](https://github.com/BigOleHealz/Video-Game/actions/runs/49662117627) used the original tower.

After the first discarded frame, the capture script changed the game clock between 14:00 and 22:00 and waited for the Miami view, podiums and pipelines. All 27 samples reported a connected client and zero light key changes. The viewport for each sample is listed below in CSS pixels. Only the player arrival uses the ordinary player camera. The phone keeps the HUD with a positioned river camera. For all other views the HUD was hidden. Positions and targets below are world metres (x, y, z). Counts are whole-frame draws and triangles.

| Tier | Hour | View | Viewport | Camera → target | Draws | Triangles |
| --- | --- | --- | --- | --- | ---: | ---: |
| low | 14:00 | [Player arrival](arrival-low-14.png) | 1280 × 800 | Third person | 119 | 339,997 |
| low | 14:00 | [Portrait HUD](phone-low-14.png) | 390 × 844 | -1078, 25, -7450 → -1157, 115, -7710 | 98 | 259,823 |
| low | 14:00 | [River](river-low-14.png) | 1280 × 800 | -1078, 25, -7450 → -1157, 115, -7710 | 134 | 338,531 |
| low | 14:00 | [Close glass](glass-low-14.png) | 1280 × 800 | -1128, 105, -7616 → -1155, 106, -7710 | 133 | 330,163 |
| low | 14:00 | [Brickell](across-low-14.png) | 1280 × 800 | -1195, 5, -7560 → -1150, 112, -7710 | 139 | 353,462 |
| low | 14:00 | [Aerial](air-low-14.png) | 1280 × 800 | -1335, 312, -7781 → -1157, 182, -7710 | 124 | 327,855 |
| low | 14:00 | [Quay](quay-low-14.png) | 1280 × 800 | -1184, 3, -7628 → -1157, 91, -7710 | 107 | 300,527 |
| low | 14:00 | [Distant skyline](horizon-low-14.png) | 1280 × 800 | -440, 164, -7320 → -1157, 123, -7710 | 120 | 274,736 |
| low | 14:00 | [Moving in](transition-low-14.png) | 1280 × 800 | -540, 164, -7374 → -1157, 123, -7710 | 126 | 284,559 |
| low | 14:00 | [Bay](bay-low-14.png) | 1280 × 800 | -700, 130, -7403 → -1157, 123, -7710 | 139 | 311,638 |
| low | 14:00 | [East end](nose-low-14.png) | 1280 × 800 | -870, 167, -7631 → -1157, 135, -7710 | 156 | 368,241 |
| low | 22:00 | [Brickell](across-low-22.png) | 1280 × 800 | -1195, 5, -7560 → -1150, 112, -7710 | 151 | 390,212 |
| low | 22:00 | [Bay](bay-low-22.png) | 1280 × 800 | -700, 130, -7403 → -1157, 123, -7710 | 146 | 336,894 |
| low | 22:00 | [River](river-low-22.png) | 1280 × 800 | -1078, 25, -7450 → -1157, 115, -7710 | 143 | 372,626 |
| low | 22:00 | [Quay](quay-low-22.png) | 1280 × 800 | -1184, 3, -7628 → -1157, 91, -7710 | 121 | 340,738 |
| medium | 14:00 | [River](river-medium-14.png) | 1280 × 800 | -1078, 25, -7450 → -1157, 115, -7710 | 266 | 794,212 |
| medium | 14:00 | [Close glass](glass-medium-14.png) | 1280 × 800 | -1128, 105, -7616 → -1155, 106, -7710 | 536 | 1,420,968 |
| medium | 14:00 | [Brickell](across-medium-14.png) | 800 × 500 | -1195, 5, -7560 → -1150, 112, -7710 | 246 | 827,028 |
| medium | 14:00 | [Aerial](air-medium-14.png) | 640 × 400 | -1335, 312, -7781 → -1157, 182, -7710 | 380 | 1,445,140 |
| medium | 14:00 | [Quay](quay-medium-14.png) | 800 × 500 | -1184, 3, -7628 → -1157, 91, -7710 | 268 | 968,335 |
| medium | 14:00 | [Terrace](terrace-medium-14.png) | 800 × 500 | -1252, 270, -7783 → -1157, 210, -7710 | 340 | 1,058,332 |
| medium | 14:00 | [Bay](bay-medium-14.png) | 800 × 500 | -700, 130, -7403 → -1157, 123, -7710 | 636 | 1,272,574 |
| medium | 14:00 | [East end](nose-medium-14.png) | 640 × 400 | -870, 167, -7631 → -1157, 135, -7710 | 291 | 759,325 |
| medium | 22:00 | [Brickell](across-medium-22.png) | 800 × 500 | -1195, 5, -7560 → -1150, 112, -7710 | 263 | 871,449 |
| medium | 22:00 | [Bay](bay-medium-22.png) | 800 × 500 | -700, 130, -7403 → -1157, 123, -7710 | 292 | 671,390 |
| medium | 22:00 | [River](river-medium-22.png) | 512 × 320 | -1078, 25, -7450 → -1157, 115, -7710 | 577 | 1,454,183 |
| medium | 22:00 | [Quay](quay-medium-22.png) | 800 × 500 | -1184, 3, -7628 → -1157, 91, -7710 | 284 | 1,019,627 |

## Budgets and loading

[All eight Low performance views passed](https://github.com/BigOleHealz/Video-Game/actions/runs/49699290918/job/153092345704) with the silvered glass. The limits remain 270 draws and 800,000 triangles per heading.

| Position | Ahead | Left | Behind | Right |
|---|---:|---:|---:|---:|
| Ocean Drive | 143 / 601,021 | 140 / 647,036 | 123 / 597,275 | 73 / 414,892 |
| Brickell Avenue | 175 / 417,976 | 184 / 388,564 | 152 / 346,213 | 143 / 304,384 |

The capture run peaked at 184 draws and 647,036 triangles. A later [repeat with more Miami work](https://github.com/BigOleHealz/Video-Game/actions/runs/49716216710/job/153150930832) peaked at 184 draws and 670,446 triangles.

After incorporating Bayfront’s tower updates from `e30dd3894`, the sail still uses 11,518 skin and 21,932 detail triangles on both tiers. All Miami shaft skins together use 25,287 triangles and the whole far layer uses 106,157. The static Miami entry share is 59,671 source bytes and the built district tower tables total 75,131 bytes. The regenerated table differs from that base only at `dt-w995059087`.

Before the glass change, the local Miami zone benchmark used the River Mouth Marina start instead of Ocean Drive, 31 cars, 22 pedestrians, 30 simulated seconds per phase and the same Node 22 setup on an Apple M2 Pro. Both rooms went back to sleep. The denser shell trades more parts and a longer fill for accurate openings. A single run per revision cannot resolve a small difference in steady-state time.

| Revision | Awake mean / p99 (ms) | Building meshes | Fill ticks | Fill p99 (ms) |
| --- | ---: | ---: | ---: | ---: |
| 83867a3d9 | 0.437 / 1.250 | 281 | 231 | 3.50 |
| f9285cb8e | 0.429 / 1.249 | 343 | 267 | 3.57 |

The original separate 16-bot server timing check exceeded its 4 ms p99 target locally on both the development branch (4.653 ms) and baseline (4.886 ms). The [approximations](../../approximations.md#downtown--miami-river-sail-tower-1973) describe the collision tolerance and what changes during destruction.
