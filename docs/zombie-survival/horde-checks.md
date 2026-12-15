# Harbor Key horde checks

The test profile stays opt-in on the server. Run the full performance scene again with a powered safehouse when fortifications are available. A real phone and a production-sized host still need coverage.

## Server

Run `PERF_SECONDS=1800 pnpm --filter @game/server perf:hordes` with Node 22. Each profile measures 54,000 simulation ticks with 16 moving bots, five accelerated resets, the same seed, a wave 12 start and eight scripted conversions. Bots recover health each tick. The probe times the room step, then encodes and decodes a representative snapshot every other tick outside the timing window.

| Total cap | Mean tick | p99 tick | Peak sampled bytes | Samples at cap / 27,000 | Missing infected IDs | Last heap sample |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 32 | 2.43 ms | 5.63 ms | 6,169 | 27,000 | 0 | 126.1 MiB |
| 50 | 2.57 ms | 6.27 ms | 6,241 | 24,490 | 0 | 127.9 MiB |

The table shows the local repeat after the competing browser and full unit runs ended. The first, contended pass exceeded 4 ms mean and 8 ms p99 at both limits. The 32-body pass measured 5.01 ms mean and 41.34 ms p99. The 50-body pass measured 4.79 ms and 22.79 ms. A separate short sweep used test-only overrides of the two wave limits, in steps of two from 50 to 34 with eight slots reserved. Every 60-second sample passed the timing targets. The long runs simulate 30 minutes of game time each. They do not measure 30 minutes of browser memory or the cost of serving 16 sockets.

## Client

An initial two-browser test received every infected ID. In a separate street view, the close character pool left most of the horde invisible. The fix keeps the nearest animated cast and adds one instanced body layer for the remaining live infected out to at least 80 metres. Specialist outfits and attack cues use their existing layers.

The local WebGPU probe used a 960 × 540 Chromium viewport, touch emulation on Low and the same fixed view along the east avenue. It staged a wave 12 crowd inside the wave 7 storm with full rainfall, repeatedly positioned the bodies in six columns and kept the player and 15 stand-ins near the plaza. It sampled animation frame intervals for eight seconds per population after settling. The stage, positions and eight additional bodies were scripted for repeatability. The HUD reflects that setup. The measurements cover this view only.

| Profile | Crowd | Rendered IDs | Frame p95 | Peak draws | Peak triangles |
| --- | ---: | ---: | ---: | ---: | ---: |
| Low | 32 | 32 | 20.8 ms | 215 | 559,605 |
| Low | 50 | 50 | 19.8 ms | 215 | 590,300 |
| Medium | 32 | 32 | 36.7 ms | 784 | 1,556,893 |
| Medium | 50 | 50 | 38.7 ms | 782 | 1,587,055 |

The two Medium samples miss the 20 ms frame target. Low meets 33 ms. Before the visibility change, the six- and twelve-rig limits hid the rear ranks. In that version the same 50-body scene recorded 18.9 ms on Low and 39.1 ms on Medium. With the extra bodies visible and continuous moon shadows, Medium recorded 1,194 draws and 35.5 ms. Letting moon shadows fade under dense cloud reduced the draw count. These runs do not establish a frame-time gain. Chromium also logged shader pipeline errors on existing piling and marine materials.

| Low | Medium |
| --- | --- |
| ![Full crowd on Low](../screenshots/harbor-key/low-horde.jpg) | ![Full crowd on Medium](../screenshots/harbor-key/medium-horde.jpg) |

The Medium capture shows water controls on the scripted observer. These captures test crowd rendering only. The ordinary player route and two-client replication are exercised separately in `e2e/zombies.spec.ts`.
