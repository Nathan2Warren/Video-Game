# Free Roam arrivals in Miami

[South Beach by day](https://goytheftauto.live/?at=miami) · [After dark](https://goytheftauto.live/?at=miami&time=22)

For a fresh join, choose **Start in Miami** beside Play or in a Bay room. The saved preference highlights the last choice in this browser. Play and Join keep their original destinations. A resumed character keeps its position.

## Cloud Chromium

These are [production game captures](https://github.com/BigOleHealz/Video-Game/actions/runs/49036880970) with the Node server. The daytime desktop uses the quick start. At night the player taps the named Bay room in portrait and rotates to landscape to play. The first frame is taken as soon as loading finishes, with a second view after streaming. The desktop goes from 1280×800 to 832×468 and the phone from 390×844 to 844×390. Captures use a fixed appearance. The signed-in browser test covers saved appearance.

| Tier and input | Menu | Room list | First frame | Settled | Draws | Triangles | Textures (MB) | Light changes |
| --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: |
| Low desktop, 14:00 | [Home](low-14-home.png) | [Bay 1](low-14-lobby.png) | [Arrival](low-14-arrival.png) | [Beach](low-14-settled.png) | 73 | 102,404 | 162.31 | 0 |
| Low touch, 22:00 | [Home](low-22-home.png) | [Bay 1](low-22-lobby.png) | [Arrival](low-22-arrival.png) | [Beach](low-22-settled.png) | 86 | 125,669 | 161.59 | 0 |
| Medium desktop, 14:00 | [Home](medium-14-home.png) | [Bay 1](medium-14-lobby.png) | [Arrival](medium-14-arrival.png) | [Beach](medium-14-settled.png) | 142 | 346,559 | 450.59 | 0 |
| Medium touch, 22:00 | [Home](medium-22-home.png) | [Bay 1](medium-22-lobby.png) | [Arrival](medium-22-arrival.png) | [Beach](medium-22-settled.png) | 199 | 622,271 | 445.21 | 0 |

The first attempt revealed water before the sand was drawn. The revised client requests the coast and building data after checking the server's Hello. It keeps input on hold until the local collision tiles are built, then finishes the incremental ground build under the loading screen. After the first shader draw it waits for a server acknowledgement before revealing the beach. All four captures confirmed the live connection and ground at y = 0. A failed 15-second collider load returns the player home to retry.

## Size and server timing

The combined source of `home.ts` and `lobby.ts` at gzip level 9 grew from 13,082 to 13,683 bytes against `76948d3f`, a 601-byte increase. The menu fetched no Miami view, coast, building data or tables before joining. No new models, textures, lights or protocol fields.

`pnpm --filter @game/server perf:miami` on the original base `5a117ff5` before and after adding the lobby. Each phase lasted 30 seconds with 31 cars and 22 pedestrians per room.

| Room | Tick mean (ms) | Tick p99 (ms) | Heap (MB) | RSS (MB) |
| --- | ---: | ---: | ---: | ---: |
| Idle before | 0.262 | 0.598 | 127.0 | 555 |
| Idle after | 0.267 | 0.608 | 125.6 | 612 |
| Awake before | 0.354 | 1.191 | 131.5 | 567 |
| Awake after | 0.370 | 1.253 | 130.2 | 616 |

RSS rose by 57 MB idle and 49 MB awake. Heap fell in both states and after sleep (131.2 to 129.9 MB). The first wake tick took 3.63 ms before and 3.65 ms after. Filling the remaining tiles took 70 ticks with p99 of 2.38 and 2.32 ms respectively. Both first wakes exceeded 2 ms. There is no production server tick change.

## Reproduction

Run the production build for the screenshots. The automated gameplay tests run without built assets using `pnpm e2e --trace off --project=default --workers=1 e2e/miami-start.spec.ts e2e/lobby.spec.ts e2e/access-code.spec.ts`. The join test delays the building chunk through the first snapshot, measures the first five seconds on the sand, moves 20 m and checks the same character resumes within one metre.

The South Beach pose is shared with the existing place link. The second pose for #1312 is a chosen point inside Bayfront Park looking east. See [approximations](../../approximations.md).
