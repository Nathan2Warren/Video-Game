# First frame after respawn

[South Beach](https://goytheftauto.live/?at=miami) · [Bayfront Park](https://goytheftauto.live/?at=bayfront-park) · [Cloud run 49035309532](https://github.com/BigOleHealz/Video-Game/actions/runs/49035309532)

The production build ran against the authoritative server in headless Chromium. A fall killed the player 2 m from the return point. Each image shows the first completed frame after respawn. Nearby effects from the fall can still be visible. The park's streaming scenery varies on this first frame. The adjacent JSON files record the first predicted and displayed coordinates, reference feet height, worst displacement, shader light changes and browser errors.

| First visible frame | Draws | Triangles | Texture MB | Frames in sample |
|---|---:|---:|---:|---:|
| [Bayfront Park · low · 14:00](bayfront-park-low-14.png) | 84 | 232,704 | 135.40 | 6 |
| [Bayfront Park · low · 22:00](bayfront-park-low-22.png) | 92 | 261,990 | 135.40 | 6 |
| [Bayfront Park · medium · 14:00](bayfront-park-medium-14.png) | 159 | 748,684 | 384.62 | 5 |
| [Bayfront Park · medium · 22:00](bayfront-park-medium-22.png) | 153 | 705,433 | 384.36 | 4 |
| [South Beach · low · 14:00](miami-low-14.png) | 78 | 131,030 | 160.22 | 7 |
| [South Beach · low · 22:00](miami-low-22.png) | 85 | 149,906 | 160.22 | 7 |
| [South Beach · medium · 14:00](miami-medium-14.png) | 175 | 539,121 | 418.60 | 6 |
| [South Beach · medium · 22:00](miami-medium-22.png) | 154 | 425,780 | 407.16 | 5 |

The camera now follows the live avatar immediately. Its first target was 0.55 m from the new position in all eight captures. All eight captures started on the intended ground at y = 0 m. Predicted and displayed positions agreed from the first sampled frame. Over five seconds the maximum measured displacement was 0 m. No light changes or browser errors were recorded. The small sample counts reflect software rendering and do not establish a desktop frame rate. The separate browser suite covered South Beach, Bayfront Park, the original mainland and an offshore cold arrival.

## Reproduce

Run `pnpm e2e --trace off --project=default --workers=1 e2e/miami-respawn.spec.ts` in an e2e checkout without built assets. For the production checks build the assets and client first, then run the same spec with `MIAMI_RESPAWN_REVIEW=low` or `medium` on a cloud runner. The test uses its own production server for capture.

## Server results

`pnpm --filter @game/server perf:miami` with 31 cars and 22 pedestrians per room, 30 s per phase

| Phase | Parent mean / p99 (ms) | PR mean / p99 (ms) | Heap before → after (MB) | RSS before → after (MB) |
|---|---:|---:|---:|---:|
| Idle | 0.265 / 0.589 | 0.281 / 0.637 | 127.5 → 126.2 | 633 → 625 |
| Awake | 0.362 / 1.216 | 0.383 / 1.272 | 132.0 → 130.8 | 643 → 628 |
| Asleep | — | — | 131.7 → 130.5 | 643 → 629 |

Wake tick 3.67 → 4.07 ms. Fill p99 2.31 → 2.69 ms. Separate local 16-player `pnpm perf:server` exceeded 2 / 4 ms at 2.014 / 4.781 ms mean / p99. Parent also missed p99 at 4.890 ms and its driver missed the café, so this is an incomplete comparison. No limit was raised.
