# Brickell Key Drive · #1230

Local game review on the original three-ticket stack, before rebasing onto main. The bridge geometry is unchanged. The screenshots include the other two bridge changes and do not capture subsequent unrelated changes on main. Chrome WebGL2, 1080 × 608, HUD hidden, fixed debug cameras. Start at `?play&at=brickell-key-bridge`.

## Boat passage

The [server regression](../../../../packages/server/src/miami-tables.test.ts) checks a 130 m run under both decks after the depth survey landed in #2043. Run `pnpm exec vitest run --maxWorkers=1 packages/server/src/miami-tables.test.ts -t '#1230'`.

A swimmer boards each boat in a quiet game room. With the Miami zone awake and the built depth table loaded, the player holds forward from rest. The route follows packet-local x −5582 between z 980 and 1110 in both directions. The test samples the seabed at the center and both edges of each hull on every tick.

- The 2.70 m wide speedboat passes under both decks in order and reaches open water on the other side.
- The Paloma stays afloat. Its bow stops within 10 cm of the first deck and stays outside under continued throttle.

This track is a gameplay check between estimated piers. The position of the charted 14.935 m opening remains unresolved.

See [measurement limits and open items](../../approximations.md).

## Eastbound toward the island

| Quality | 14:00 | 22:00 |
|---|---|---|
| Low | ![Eastbound toward the island, low at 14:00](low-key-crest-14.png) | ![Eastbound toward the island, low at 22:00](low-key-crest-22.png) |
| Medium | ![Eastbound toward the island, medium at 14:00](medium-key-crest-14.png) | ![Eastbound toward the island, medium at 22:00](medium-key-crest-22.png) |

## The span from the water

| Quality | 14:00 | 22:00 |
|---|---|---|
| Low | ![The span from the water, low at 14:00](low-key-span-14.png) | ![The span from the water, low at 22:00](low-key-span-22.png) |
| Medium | ![The span from the water, medium at 14:00](medium-key-span-14.png) | ![The span from the water, medium at 22:00](medium-key-span-22.png) |

## Curved median and slab from above

| Quality | 14:00 | 22:00 |
|---|---|---|
| Low | ![Curved median and slab from above, low at 14:00](low-key-median-14.png) | ![Curved median and slab from above, low at 22:00](low-key-median-22.png) |
| Medium | ![Curved median and slab from above, medium at 14:00](medium-key-median-14.png) | ![Curved median and slab from above, medium at 22:00](medium-key-median-22.png) |

## Render counters

One sample per screenshot. All samples had zero light-key changes. Frame time and sustained performance were outside this capture.

| Camera | Tier | Hour | Draw calls | Triangles | Texture MB |
|---|---|---:|---:|---:|---:|
| Eastbound toward the island | low | 14 | 77 | 141,291 | 118.34 |
| Eastbound toward the island | low | 22 | 87 | 172,597 | 118.38 |
| The span from the water | low | 14 | 126 | 247,886 | 118.38 |
| The span from the water | low | 22 | 134 | 275,292 | 118.38 |
| Curved median and slab from above | low | 14 | 78 | 141,739 | 118.38 |
| Curved median and slab from above | low | 22 | 88 | 174,105 | 118.38 |
| Eastbound toward the island | medium | 14 | 134 | 359,463 | 393.02 |
| Eastbound toward the island | medium | 22 | 249 | 722,850 | 393.15 |
| The span from the water | medium | 14 | 568 | 1,307,156 | 430.19 |
| The span from the water | medium | 22 | 582 | 1,357,716 | 430.19 |
| Curved median and slab from above | medium | 14 | 136 | 352,463 | 430.19 |
| Curved median and slab from above | medium | 22 | 145 | 381,200 | 430.19 |
