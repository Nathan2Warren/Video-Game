# South Beach street order · #1266

Map data © OpenStreetMap contributors, via Overture Maps.

Local review of `5dabfa140` on 2026-12-16. [PR #2003](https://github.com/BigOleHealz/Video-Game/pull/2003) supplied the order checks and revised arrivals. Matt approved the MI6 street order and player views for [#1198](https://github.com/BigOleHealz/Video-Game/issues/1198) on 2026-12-16. [#1425](https://github.com/BigOleHealz/Video-Game/issues/1425) and [#1426](https://github.com/BigOleHealz/Video-Game/issues/1426) remain open despite the merged facades.

## Player starts

Fresh guest contexts joined the local game at 1280 × 720 on headless Chrome with Metal and WebGL. The HUD was hidden. The camera stayed attached to the player until the start image and frame sample were saved. Measurements use separate maxima for draws and triangles over at least 1.5 seconds of complete gameplay frames after `buildMiami()` and shader warm-up. A direct warm-up draw can double the counters if read in the same frame.

| Low start | Hour | Frames | Draws | Triangles |
|---|---:|---:|---:|---:|
| [The Delayno](https://goytheftauto.live/?at=delano&time=14) | 14:00 | 91 | 82 | 264,613 |
| [The Delayno](https://goytheftauto.live/?at=delano&time=22) | 22:00 | 92 | 86 | 276,103 |
| [Ocean Drive at 10th](https://goytheftauto.live/?at=ocean-drive-night&time=14) | 14:00 | 92 | 186 | 635,808 |
| [Ocean Drive at 10th](https://goytheftauto.live/?at=ocean-drive-night&time=22) | 22:00 | 91 | 193 | 682,456 |

All four starts were below 270 draws and 800,000 triangles. The links above are for replay. These samples cover the two local arrival views only. The separate four-direction performance suite was not run.

- Ocean Drive starts at packet (141, −648), looking north along the park side of the street.
- The Delayno starts at packet (211.7, −1935.7), the [reviewed hotel-side position](../../approximations.md#the-delayno-1685-collins-avenue--1263--2026-12-15). A foreground pole crosses the entrance in the player camera. Keep the [original west-side angle](https://goytheftauto.live/?at=4694,2165,-1.571) separate when reviewing the Sagamoor, Nationale and Delayno.
- The [Ocean Drive comparison](https://goytheftauto.live/?at=4653,3374,1.38) shows separate facades and a legible Palais sign. The Congrats name sits outside the readable part of this view. From the west sidewalk a palm crosses the Delayno and the Nationale appears at the right edge. The three Collins hotels are identifiable together in the numbered 16th to 17th panel. Neither player angle shows all three clearly.

## Reading the strips

[Original PNGs and JSON measurements](https://github.com/BigOleHealz/Video-Game/tree/fffeb21f37af3dfcae15b24e758e0a2f85ceec54/docs/miami/review/1266/5dabfa140/order) are pinned to the evidence commit in the PR history.

| Street | Low 14:00 | Low 22:00 | Medium 14:00 | Medium 22:00 |
|---|---|---|---|---|
| Ocean Drive | [Day](https://github.com/BigOleHealz/Video-Game/blob/fffeb21f37af3dfcae15b24e758e0a2f85ceec54/docs/miami/review/1266/5dabfa140/order/ocean-drive-low-14.png) | [Night](https://github.com/BigOleHealz/Video-Game/blob/fffeb21f37af3dfcae15b24e758e0a2f85ceec54/docs/miami/review/1266/5dabfa140/order/ocean-drive-low-22.png) | [Day](https://github.com/BigOleHealz/Video-Game/blob/fffeb21f37af3dfcae15b24e758e0a2f85ceec54/docs/miami/review/1266/5dabfa140/order/ocean-drive-medium-14.png) | [Night](https://github.com/BigOleHealz/Video-Game/blob/fffeb21f37af3dfcae15b24e758e0a2f85ceec54/docs/miami/review/1266/5dabfa140/order/ocean-drive-medium-22.png) |
| Collins Avenue | [Day](https://github.com/BigOleHealz/Video-Game/blob/fffeb21f37af3dfcae15b24e758e0a2f85ceec54/docs/miami/review/1266/5dabfa140/order/collins-avenue-low-14.png) | [Night](https://github.com/BigOleHealz/Video-Game/blob/fffeb21f37af3dfcae15b24e758e0a2f85ceec54/docs/miami/review/1266/5dabfa140/order/collins-avenue-low-22.png) | [Day](https://github.com/BigOleHealz/Video-Game/blob/fffeb21f37af3dfcae15b24e758e0a2f85ceec54/docs/miami/review/1266/5dabfa140/order/collins-avenue-medium-14.png) | [Night](https://github.com/BigOleHealz/Video-Game/blob/fffeb21f37af3dfcae15b24e758e0a2f85ceec54/docs/miami/review/1266/5dabfa140/order/collins-avenue-medium-22.png) |

[Hotel-side start](https://github.com/BigOleHealz/Video-Game/blob/fffeb21f37af3dfcae15b24e758e0a2f85ceec54/docs/miami/review/1266/5dabfa140/order/start-delano-low-14.png) · [Ocean Drive at night](https://github.com/BigOleHealz/Video-Game/blob/fffeb21f37af3dfcae15b24e758e0a2f85ceec54/docs/miami/review/1266/5dabfa140/order/start-ocean-drive-night-low-22.png) · [Collins west](https://github.com/BigOleHealz/Video-Game/blob/fffeb21f37af3dfcae15b24e758e0a2f85ceec54/docs/miami/review/1266/5dabfa140/order/start-collins-west-low-14.png) · [The Congrats and The Palais](https://github.com/BigOleHealz/Video-Game/blob/fffeb21f37af3dfcae15b24e758e0a2f85ceec54/docs/miami/review/1266/5dabfa140/order/start-congrats-palais-low-14.png)

The saved strips contained 48 panels and 136 labels. Every label matched the street register and the shipped name. Pixel checks found each number plate, both lines of text and the marker at the projected point. The two plan thumbnails and Cardoza detail in this directory predate this capture.

| File stem | Panels per strip | Sites | Coverage |
|---|---:|---:|---|
| `ocean-drive` | 5 | 24 | 6th to 15th. Only #12, Deco Welcome Center, is east of the street. |
| `collins-avenue` | 7 | 10 | 8th to the last mapped point between 18th and 19th. #4 and #5 are west. |

Each stem has `-low-14.png`, `-low-22.png`, `-medium-14.png` and `-medium-22.png` variants. Read the north-up panels from bottom to top. Each street starts at #1. Overlapping panels assign each site one marker at its footprint's interior point, projected through the live camera. The two Collins panels covering 14th to 16th retain street continuity without adding landmarks. The mapped avenue ends short of the 19th Street intersection.

Three Ocean Drive labels use the shipped names in place of the early wording in #1266. They are #6 [Views Cafe](https://github.com/BigOleHealz/Video-Game/pull/1940), #22 [Netherland Condominium](https://github.com/BigOleHealz/Video-Game/pull/1946) and #24 [The Cressent](https://github.com/BigOleHealz/Video-Game/pull/1947). Netherland Condominium follows the documented residential exception. No survey controls, facade records, palette or game code changed.

## Reproduction

With Node 22, pnpm 10.28, built assets and the local game running, use the client URL for that checkout. The captured run used port 5466 with `VITE_SERVER_URL=http://127.0.0.1:8866`.

```sh
node tools/miami/deco-shots.mjs --order --starts --comparisons --channel chrome \
  --url http://127.0.0.1:5466/ --out /tmp/mi6-order
```

The optional `--starts` saves the player views and samples. `--comparisons` adds the two original street checks on Low at 14:00. Each strip has a JSON file with camera views, site keys, names, addresses and projected marker positions.

Nine focused Vitest suites passed with one worker, 143 distinct tests in total after the order suite rerun.

- `tools/miami/src/` — `street-order.test.ts` (41, including one regression for the generated labels), `miami-data.test.ts` (39), `place-list.test.ts` (9), `ocean-drive-cafes.test.ts` (13).
- `packages/shared/src/world/places.test.ts` (15) and `packages/server/src/place-links.test.ts` (9).
- `packages/client/src/miami/` — `hero-districts.test.ts` (5), `venue-stage.test.ts` (8), `ocean-drive-cafes-view.test.ts` (4).
