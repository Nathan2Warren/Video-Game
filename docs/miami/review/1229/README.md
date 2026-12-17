# Brickell Avenue Bridge

[Start at the crest after rollout](https://goytheftauto.live/?at=brickell-avenue-bridge) · [Survey, sources and estimates](../../approximations.md#brickell-avenue-drawbridge-1229)

| Southeast bank, June 2015 | Medium, closed |
| --- | --- |
| [![Brickell Avenue Bridge from the southeast in 2015](https://upload.wikimedia.org/wikipedia/commons/thumb/6/64/Brickell_Avenue_Bridge_from_southeast_in_2015.jpg/960px-Brickell_Avenue_Bridge_from_southeast_in_2015.jpg)](https://commons.wikimedia.org/wiki/File:Brickell_Avenue_Bridge_from_southeast_in_2015.jpg) | ![Game from the southeast](medium-southeast-14.jpg) |

[Phillip Pessar, 16 June 2015, adjusted by Steve Morgan](https://commons.wikimedia.org/wiki/File:Brickell_Avenue_Bridge_from_southeast_in_2015.jpg), [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/). The comparison uses the Commons thumbnail. The game approximates the pale pier houses, bronze reliefs, open parapets, steel ribs and fender piles. The gate setback and opening angle follow the other in-game drawbridges.

## Play check

The named place loaded into a real local game room. Chromium used WebGPU at 1120 × 630. The camera follows the spawned character in the first row. Other angles use the game camera override, including the driver's eye position. The hour was set to 14 and 22 with the client clock. Ambient road traffic and police were off.

The server staged a waiting car and a Paloma cruiser. Its test air draft was 8 m to simulate a tall mast, with the original boat model. The test advanced the initial closed wait, watched the room raise both leaves to 20°, moved the cruiser into the channel for the picture and removed the fixtures. The room lowered the leaves, lifted the gates and returned to Closed. The test left the time spent in each moving phase to the server.

On each tier, keyboard input took the player north from the crest to 34 m past the centre, then south through both hinges and both gates, a return leg of over 68 m. All 240 sampled foot positions were within 1 mm of the simulated deck. The separate capsule test follows both outside sidewalks. The shared simulation drives both roads from street to street.

| View | Low day | Low night | Medium day | Medium night |
| --- | --- | --- | --- | --- |
| Crest | ![Crest, low at 14](low-crest-14.jpg) | ![Crest, low at 22](low-crest-22.jpg) | ![Crest, medium at 14](medium-crest-14.jpg) | ![Crest, medium at 22](medium-crest-22.jpg) |
| Southeast | ![Southeast, low at 14](low-southeast-14.jpg) | ![Southeast, low at 22](low-southeast-22.jpg) | ![Southeast, medium at 14](medium-southeast-14.jpg) | ![Southeast, medium at 22](medium-southeast-22.jpg) |
| From the water | ![From the water, low at 14](low-water-14.jpg) | ![From the water, low at 22](low-water-22.jpg) | ![From the water, medium at 14](medium-water-14.jpg) | ![From the water, medium at 22](medium-water-22.jpg) |
| Driver | ![Driver, low at 14](low-driver-14.jpg) | ![Driver, low at 22](low-driver-22.jpg) | ![Driver, medium at 14](medium-driver-14.jpg) | ![Driver, medium at 22](medium-driver-22.jpg) |
| Open channel | ![Open channel, low at 14](low-raised-14.jpg) | ![Open channel, low at 22](low-raised-22.jpg) | ![Open channel, medium at 14](medium-raised-14.jpg) | ![Open channel, medium at 22](medium-raised-22.jpg) |
| Waiting car | ![Waiting car, low at 14](low-gate-14.jpg) | ![Waiting car, low at 22](low-gate-22.jpg) | ![Waiting car, medium at 14](medium-gate-14.jpg) | ![Waiting car, medium at 22](medium-gate-22.jpg) |

## Cost at the crest

After building the streamed district, each sample recorded 60 intervals between displayed frames. Frame times reflect this Mac and the local development build. All captured views recorded zero light key changes.

| Tier | Hour | Draws | Triangles | Frame p95 |
| --- | --- | ---: | ---: | ---: |
| low | 14 | 167 | 403,525 | 18.2 ms |
| low | 22 | 174 | 433,449 | 18.2 ms |
| medium | 14 | 310 | 945,494 | 21.5 ms |
| medium | 22 | 324 | 1,001,051 | 18.7 ms |

The bridge uses the same material buckets for stationary parts, two rigid leaf meshes, two pairs of gate arms and one flashing signal mesh. None of the gate pieces add scene lights.
