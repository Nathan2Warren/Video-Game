# Miami district loading (#1361)

[Start in Miami](https://goytheftauto.live/?at=miami&stats) · [Ocean Drive](https://goytheftauto.live/?at=ocean-drive&stats) · [Brickell](https://goytheftauto.live/?at=brickell-ave&stats) · [Star Island](https://goytheftauto.live/?at=2639,-8423&stats) · [MacArthur](https://goytheftauto.live/?at=macarthur&stats)

The links open the live map. Use the same query on the PR build to see the streaming change before deployment.

## What loads

The core owns the coast, distant skyline, shared prediction code and the compact blockout. Camera distance to the nearest 256 m tile drives each view. Low loads at 800 m, Medium and High at 1,200 m. All three release the view 300 m beyond the entry radius. A late import cannot reattach a dropped group. The predicted player's 200 m collision ring reads the same records, even when a detached camera leaves. The last reader releases the tables. Browser caches may retain imported code and the shared asset library retains model sources.

The generator preserves all 7,837 building ids and their 310 owner tiles. The tile directory permits decoding one building tile at a time. Street lights, trees and places are separate district tables. Places remain demand-loaded. No new gameplay actions, assets, estimated dimensions or world placements were added.

## Transfer sizes

The measured production build uses Brotli for files with precompressed copies, gzip for other text and the original encoded bytes for MIAT tables. Each row includes the complete static dependency graph beyond the entry and core. Districts count shared modules and model LODs again as if visited first. These are conservative independent totals and should not be added together.

| Lazy import | JS including dependencies (B) | Data (B) | Medium models (B) | Total (B) |
| --- | ---: | ---: | ---: | ---: |
| Core | 72,842 | 916,773 | 0 | 989,615 |
| South Beach | 7,960 | 212,827 | 2,878,550 | 3,099,337 |
| Brickell and Downtown | 11,086 | 449,305 | 2,096,622 | 2,557,013 |
| Islands | 98 | 67,607 | 1,652,665 | 1,720,370 |
| Crossings | 7,120 | 18,969 | 1,652,665 | 1,678,754 |

Core data includes 391,050 B of compact blockout, 5,040 B of district directory and 520,683 B of ground. District data includes places even where there is no active reader. Models include the reused palm and oak levels of detail and scrub cards, plus the lifeguard tower and moored boats where applicable. There are no new texture sources.

The static entry walk measures 53,308 B of Miami source against the unchanged 70,000 B limit. On top of `5a117ff5`, the compressed HTML and static JS graph went from 1,347,384 to 1,346,503 B. Gzipped manifest growth was 531 B. The combined difference is −350 B. The browser transfer includes the rest of the game.

## Production browser checks

[All 16 screenshots and the four network traces](https://github.com/BigOleHealz/Video-Game/tree/miami-district-loading/docs/miami/review/1361) · [Cloud Chromium run](https://github.com/BigOleHealz/Video-Game/actions/runs/49024740864)

The production build at 470186f0 was captured at 832 × 468 using SwiftShader. The review run used the same game files before the temporary capture workflow was removed. After these captures, the branch was rebased and the initial loading screen was kept up during the first district build. The captures show the settled views. The full suite runs the district checks at 1280 × 720.

Each pair is **14:00 / 22:00**. Texture sizes are decimal MB. Every sample had zero light key changes.

| District | Low draws | Low triangles | Low MB | Medium draws | Medium triangles | Medium MB |
|---|---:|---:|---:|---:|---:|---:|
| South Beach | 70 / 75 | 88,329 / 106,640 | 117.49 / 117.49 | 141 / 149 | 467,078 / 486,136 | 429.94 / 430.03 |
| Brickell and Downtown | 112 / 122 | 170,379 / 202,761 | 135.05 / 135.05 | 217 / 228 | 628,704 / 660,463 | 409.41 / 409.50 |
| Star Island | 55 / 62 | 85,724 / 100,960 | 122.21 / 122.21 | 142 / 151 | 383,277 / 398,767 | 434.06 / 434.06 |
| MacArthur | 77 / 84 | 137,782 / 152,728 | 135.05 / 135.05 | 189 / 198 | 326,029 / 341,245 | 410.39 / 410.39 |

Both starts requested core, the district directory, ground, one district script and its own lamp and tree tables. Ocean Drive loaded South Beach. Brickell Avenue loaded Brickell and Downtown. On departure, the district group and its owned textures fell to zero. On return the labels, count and bytes matched the starting set. South Beach kept 729 posts during the camera excursion, with 6 → 0 → 6 textures on Low and 5 → 0 → 5 on Medium. Brickell kept 588 posts with 5 → 0 → 5 on Low and 4 → 0 → 4 on Medium. The table uses single-frame JSON samples. The HUD updates separately and can show a later count.

**Open performance checks.** The Medium first download measured 13,518,480 B against 13,192,377 B on main at 76948d3f. The raw +326,103 B exceeded the 2 KB allowance. Neither spawn fetched a Miami chunk. Shared responses totaled 160 B less on the branch (HTML +22, main JS +110, server-origin −1,354, manifest +1,062). Three requests appeared only on the branch during the sample window, a civilian model (218,971 B), distant palm (67,931 B), and engine audio (39,361 B). Low spawn noon draws and triangles were 236 and 730,724 versus 233 and 727,768. Traffic and asset arrivals varied. Equal spawn geometry and a ≤2 KB raw increase remain unverified. Software rendering cannot establish the 50 ms desktop GPU target.

## Captures

| Place | Low 14:00 | Low 22:00 | Medium 14:00 | Medium 22:00 |
|---|---|---|---|---|
| Ocean Drive | ![south-beach low 14](south-beach-low-14.png) | ![south-beach low 22](south-beach-low-22.png) | ![south-beach medium 14](south-beach-medium-14.png) | ![south-beach medium 22](south-beach-medium-22.png) |
| Brickell | ![brickell-downtown low 14](brickell-downtown-low-14.png) | ![brickell-downtown low 22](brickell-downtown-low-22.png) | ![brickell-downtown medium 14](brickell-downtown-medium-14.png) | ![brickell-downtown medium 22](brickell-downtown-medium-22.png) |
| Star Island | ![islands low 14](islands-low-14.png) | ![islands low 22](islands-low-22.png) | ![islands medium 14](islands-medium-14.png) | ![islands medium 22](islands-medium-22.png) |
| MacArthur | ![crossings low 14](crossings-low-14.png) | ![crossings low 22](crossings-low-22.png) | ![crossings medium 14](crossings-medium-14.png) | ![crossings medium 22](crossings-medium-22.png) |

## Server

`pnpm --filter @game/server perf:miami` ran for 30 seconds per state on an Apple M2 Pro with 31 cars and 22 people per room. The same full server tables continue to drive physics.

| Post colliders | Idle mean / p99 (ms) | Awake mean / p99 (ms) | Heap idle / awake / slept (MB) | First wake (ms) | Fill p99 (ms) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Off | 0.276 / 0.637 | 0.394 / 1.217 | 126.1 / 130.7 / 130.4 | 3.63 | 2.91 |
| Lamps and trees | 0.272 / 0.609 | 0.436 / 1.348 | 125.4 / 134.0 / 132.1 | 4.01 | 3.58 |

With posts enabled the awake zone held 681 colliders, 85 building meshes and 2,610 posts and trunks. Initial filling took 70 ticks. Both first wakes exceeded 2 ms.

The separate 16-bot `pnpm perf:server` initially measured 2.127 ms mean and 5.170 ms p99. A paired run measured 1.764 / 4.868 ms on base `a466ca34` and 1.806 / 4.842 ms on the branch. The paired means passed 2 ms. Both local p99 values exceeded 4 ms.

## Reproduction

Run `pnpm assets` and `pnpm --filter @game/client build` before `pnpm exec playwright test -c perf.config.ts --trace off perf/miami-districts.spec.ts`. Setting `MIAMI_REVIEW=1` also saves day and night captures in `perf-results/miami-districts`. The checked-in captures come from cloud Chromium running the production client against the Node server. Software rendering cannot validate the 50 ms frame ceiling on a desktop GPU. That check remains open.
