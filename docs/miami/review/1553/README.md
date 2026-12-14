# Night rooms · #1553

## Production screenshots and frame measurements

[Desktop home](desktop-medium-home.png) · [Desktop lobby](desktop-medium-lobby.png) · [Phone home](phone-medium-home.png) · [Phone lobby](phone-medium-lobby.png)

The shared room clock supplied 14:00 for Bay and 22:00 for Night. The beach comparisons use the same position and 832×468 viewport. Each linked capture recorded the original player still connected, 0 light changes and no page errors. FPS and frame times come from the onscreen stats. Draw and triangle counts sample the current rendered frame. Chromium uses software WebGL2 on the cloud runners. A rounded 0 FPS represents less than half a frame per second. Desktop GPU timing remains unverified.

| View | Tier | Time | FPS | p95 ms | Worst ms | Draws | Triangles | Texture MB |
|---|---|---|---:|---:|---:|---:|---:|---:|
| [South Beach](miami-low-14.png) | low | 14:00 | 1 | 1213.4 | 1213 | 77 | 131,482 | 162.31 |
| [South Beach](miami-low-22.png) | low | 22:00 | 1 | 1197.4 | 1197 | 84 | 150,576 | 162.31 |
| [South Beach](miami-medium-14.png) | medium | 14:00 | 1 | 2026.7 | 2027 | 177 | 546,271 | 452.15 |
| [South Beach](miami-medium-22.png) | medium | 22:00 | 0 | 2210.3 | 2210 | 192 | 616,884 | 452.24 |
| [Bay skyline](bay-skyline-low-14.png) | low | 14:00 | 1 | 1223.7 | 1224 | 100 | 166,701 | 103.34 |
| [Bay skyline](bay-skyline-low-22.png) | low | 22:00 | 1 | 1159.4 | 1159 | 107 | 188,909 | 112.52 |
| [Bay skyline](bay-skyline-medium-14.png) | medium | 14:00 | 1 | 1882.4 | 1882 | 198 | 432,382 | 407.35 |
| [Bay skyline](bay-skyline-medium-22.png) | medium | 22:00 | 1 | 1966.2 | 1966 | 169 | 339,361 | 407.43 |
| [City](bay-low-14.png) | low | 14:00 | 1 | 2378.3 | 2378 | 180 | 669,948 | 115.22 |
| [City](bay-low-22.png) | low | 22:00 | 0 | 3591.6 | 3592 | 185 | 673,036 | 115.22 |
| [City](bay-medium-14.png) | medium | 14:00 | 0 | 3906.6 | 3907 | 471 | 1,420,854 | 372.28 |
| [City](bay-medium-22.png) | medium | 22:00 | 0 | 4198.7 | 4199 | 501 | 1,586,713 | 369.49 |

[Initial browser suite and captures](https://github.com/BigOleHealz/Video-Game/actions/runs/49033695553) · [Medium skyline](https://github.com/BigOleHealz/Video-Game/actions/runs/49036928047) · [Medium city at night and menus](https://github.com/BigOleHealz/Video-Game/actions/runs/49038431482).

The three-client room test and the phone controls passed. The production passes each had at least one reconnect on Medium. The table uses the successful cases across those runs. The Medium city view at night used 640×360 after two 832×468 attempts reconnected. The larger city daytime capture is from the first run. No heartbeat or performance limit was changed.
