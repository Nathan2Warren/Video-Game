# Phase 6 review

## Integration check

[Draft #1862](https://github.com/BigOleHealz/Video-Game/pull/1862) contains the surface work and #1876. The [contact preview](https://github.com/BigOleHealz/Video-Game/pull/1905) is on main. Keep the separate development opt-in. See the [release handoff](GORE-RELEASE-HANDOFF.md) for commands.

The integration at `d25a4ccec` has the same Git tree (`337934e5f`) as the local test checkout. Workspace typechecking, strict browser and performance harness compilation, targeted lint, 150 tests in eight files and all 12 damage browser scenarios passed locally. The browser run used installed Chrome with the 262-model asset build and separate local ports.

**Memory still exceeds the 5% limit.** In a fresh Medium preview run on the same tree, the five-minute sample was 161,134,840 bytes. The 30-minute sample was 172,334,712 bytes, a 6.95% increase over 240 cycles. All 11 room exits passed the cleanup assertions. The unmodified final heap assertion failed. An earlier integration exceeded the limit in both preview (+7.75%) and the legacy control (+6.82%). That control used a different revision. Matched frame-time acceptance remains open.

## Original Phase 6 review

For the remaining work, start with the [Phase 6 handoff](GORE-RELEASE-HANDOFF.md). This change stacks on [Phase 5](https://github.com/BigOleHealz/Video-Game/pull/1862) at `6fcdacb1`. The [acceptance criteria](https://github.com/BigOleHealz/Video-Game/blob/73af81acf79ad4b2929f8ab71e2e1b532477e4eb/docs/GORE.md#8-build-order-and-acceptance) live in #1829.

**Keep the draft open.** The controlled heap test exceeded 5%. The first final benchmark encountered a display cadence change. See the verification update for the visual and listening review, the initial checksum diagnosis and the Miami fix. Keep `?damagePreview=1` development-only until acceptance. No budget, network format or simulation rule changed.

## Verification update · 14 December 2026

The tested implementation is [57a1b6d5](https://github.com/BigOleHealz/Video-Game/commit/57a1b6d59b05bb48080b884ae1b9f2c273e8dcc1) on the Phase 5 stack. This section supersedes the initial review below. It keeps the original evidence for comparison. Use Node 22.24.0, pnpm 10.28.0 and the [handoff commands](GORE-RELEASE-HANDOFF.md). Set `GORE_CAPTURE_DIR` to a new absolute directory to keep the older recordings. Keep the development preview opt-in and the side-by-side viewer silent.

### Memory and retention

On this M2 Pro with macOS 15.8.1, Chrome 159.0.8154.58 and WebGPU, the guest now uses `look=0` for both 960 × 540 Medium Extreme sessions. Each path ran alone. Both missed the **unadjusted 1.05 heap ratio**. Comparing percentages alone would hide the higher preview footprint. These measurements preceded the upload changes.

| 30-minute run | Cycles | 5 min MB | 30 min MB | Growth MB | Growth | Geometries / textures, both endpoints |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| [Legacy](screenshots/gore-release/recheck/legacy-samples.json) | 240 | 139.515 | 149.608 | 10.093 | 7.23% | 393 / 200 |
| [Preview](screenshots/gore-release/recheck/preview-samples.json) | 238 | 161.378 | 172.671 | 11.293 | 7.00% | 396 / 203 |

All 11 preview exits cleared tracked records. Both runs kept 22 render targets. Backing storage changed by 5,826 and 58,206 bytes respectively. The preview added 21.86 MB at five minutes and 23.06 MB at thirty minutes. These are decimal MB, separate from texture MiB.

A [separate 237-cycle preview diagnostic](screenshots/gore-release/recheck/snap-samples.json) added Chrome heap snapshots after forced GC at five and thirty minutes and after leaving those rooms. The pauses affect timing. This run grew 8.29%. [Snapshot categories and object counts](screenshots/gore-release/recheck/snapshots.json) show 10.54 MB more compiled code in match, including 7.00 MB of instruction streams, versus 0.51 MB of object self-size growth. In the lobby, code grew 8.94 MB while object self-size grew 0.042 MB. Browser network resource records also increased by 4,215 entries. These categories measure different heaps and cannot be subtracted from the gate.

Both lobby snapshots had zero retired worlds, damage controllers, surface atlases, interiors, ragdoll managers, wound stores, transfer managers and game audio owners. Both had 605 DOM nodes, 68 JS listeners, one renderer and two scenes. The renderer path ends at a module-level Three `RendererReferenceNode.reference`. Scene paths include a light node and a module-scoped scene. No growing collection of these objects was found. Raw snapshots stay local. This explains most of the observed growth without establishing a fix for the absolute limit.

### Frame cost and resource use

With the original camera, drivers, warmup and 1280 × 720 WebGPU configuration, [six isolated High runs](screenshots/gore-release/recheck/high-before.json) reproduced the pair slowdown in every comparison. Median p95 was 16.8 → 33.3 ms and the median number of frames in the 15-second pair fell from 882 to 846. A [separate CPU and GPU API trace](screenshots/gore-release/recheck/profiles.json) found 543 of 27,193 samples under the spill draw. Chrome started 11 → 24 asynchronous pipeline builds in that interval. The longest took 45.4 → 45.5 ms, elapsed asynchronously. GPU process flush times and upload calls are proxies for GPU work. Hardware timestamps were unavailable.

Three r187 uploads DynamicDrawUsage even with an unchanged version. The new mesh publishes only the live attribute ranges on a changed pose, reuses the tube ring and avoids repeated colour work. The new regression failed on the old buffer usage. [High retest](screenshots/gore-release/recheck/high-after.json) showed baseline variability. The [next 18 runs](screenshots/gore-release/recheck/buffers.json) on Chrome 159.0.8154.59 held High pair median p95 at 16.8 → 16.8 ms with one 33.3 ms preview outlier. High crowd delivery remained 52.57 → 44.40 fps. Medium's largest frame was 183.4 → 199.9 ms.

A second trace at 28.5–43.5 seconds showed WebGPU copying the entire 40-tile pool atlas for every update. The fix uses a 128 × 128 RGBA array layer per tile and retains pending layers until the renderer uploads them. Both backends support this path. In the traced interval the payload dropped from 319 × 2,621,440 bytes to 1,385 × 65,536 bytes, **836.24 → 90.77 MB**. Time in writeTexture calls dropped from 278.6 to 33.1 ms. These profiles include instrumentation and are separate from the clean runs.

The [first 18 runs after both fixes](screenshots/gore-release/recheck/limited.json) encountered a display cadence change. Low legacy run one recorded 600 idle frames in ten seconds. The next 17 runs were near 300, including both control paths. The Mac reported low battery. At this cadence all tiers showed a median full-minute p95 of 33.4 → 33.4 ms. This misses Medium's absolute limit on both paths and cannot establish 60 Hz performance. All 18 runs still received 792 hits and passed the cap checks.

### Visual review

The [viewer log](screenshots/gore-release/recheck/range.json) now checks the complete side and overhead falls at both rates on WebGPU and WebGL2. At 8 s each actor had 12 points, one release and a sleeping assembly. Moving away cleared both assemblies and both loose pieces. Returning restored two connected assemblies, zero loose pieces and the original release counts. Every one of the 364 WebGPU frames decoded identically to the original clips. [Frame comparisons](screenshots/gore-release/recheck/falls.json) include WebGL2 against the original WebGPU clips. Mean absolute error uses 8-bit colour channels.

- WebGL2 side at [30](screenshots/gore-release/recheck/webgl-side-30.webp) and [60 fps](screenshots/gore-release/recheck/webgl-side-60.webp), overhead at [30](screenshots/gore-release/recheck/webgl-overhead-30.webp) and [60 fps](screenshots/gore-release/recheck/webgl-overhead-60.webp).
- Inspect [updated overlap](screenshots/gore-release/recheck/overlap.jpg) and [raised deck](screenshots/gore-release/recheck/deck.jpg). The original index below covers the unchanged camera positions, clothing, exposed skin, tires, glass, sand and water.
- [New paired match captures](screenshots/gore-release/recheck/live.txt) recorded six matching hits at both distances by day and night. The night street is still hard to read at play distance. The controlled lighting helps distinguish the human's backward recoil from the infected's delayed, asymmetric fall. The hand briefly obscures the hip. No visible root separation, floor crossing, repeated release, upright snap or continuing motion at rest was observed on this pair.

### Listening review

[Street recording](screenshots/gore-release/recheck/street.wav) and [indoor recording](screenshots/gore-release/recheck/bank.wav) are stereo taps after the game limiter in live High Full matches with scripted server events. The recordings include the ordinary game mix. The first human accent begins around 0.51 s and the infected around 1.63 s. The cloth attack is brief and partly masked by the ordinary impact. The original highest voice sounded like a human yelp. The infected cue now uses 0.54 playback rate and a 1,050 Hz low pass. The highest take still has a rising pitch. The indoor tail is subtle. The low wet steps are easier to separate from the lighter drops during the later crossing.

[Street event counts and peaks](screenshots/gore-release/recheck/street.json) show no new impact or vocal 33 m away, no added cues during Game FX mute at 4.60 s and zero output during N mute at 6.32 s. Game FX mute left a small residual signal in the complete mix. After unmute the next nearby impact played and the fall gave one body contact. The infected's pass over the resting body made three prints. A player crossing a controlled deposit brought the total to ten prints and ten step cues. The [bank reading](screenshots/gore-release/recheck/bank.json) confirms the indoor listener and both vocals. The viewer has no sound.

### Baseline failures

- Both #1862 and the candidate failed the unchanged single-worker poly-topple checksum on arm64 Node 22.24.0. Replaying all 72 inputs under matched Node 22.23.5 arm64 and x64 first diverged on tower-w1, storey 0, direction 2, stop 66°. The third landing z was −11.611629753613592 versus −11.611629753613595. The cosine differs in its final bit. The hashes were 3799376584 and 2250498857. All seven unmodified tests passed under x64 Node 22.23.5. No expectation or simulation code changed.
- The Phase 5 production build passed seven tests and failed all four district starts at the binary assertion on `miami/map.3ff2a66a15.bin`. The first visible minimap requested `MiamiMapTiles.images → requestLayers`. The isolated [#1832 fix](https://github.com/BigOleHealz/Video-Game/pull/1832) and its test were backported without changing the allowlist. Full map access still requests detail immediately. Minimap-only access defers that table for two minutes.

### Gate status

All 223 focused tests across 17 files passed on the code above, including the added map and upload tests. The strict harness compile, asset credits, 261-model asset build, workspace typecheck and lint also passed. The complete workspace, browser, production and GitHub results must be checked against the release head.

## Initial checkpoint

### Sound

Play a development match with `/?play&damagePreview=1&gore=full`. Use the normal Game FX control or master mute (N). The side-by-side viewer stays silent for motion review. Off adds no audio. Reduced uses only the quiet impact at 0.15 gain with a 1,350 Hz low-pass filter. Full and Extreme share the same limits. Low shares one extra slot between the vocal and accent, Medium has three slots and High has five. Four ordinary mixer slots stay available when admitting these extra sounds.

| Trigger | Credited manifest ID | Gain | Rate | Maximum length |
| --- | --- | ---: | ---: | ---: |
| Impact | bullet-body | 0.38 | 0.82 | 112 ms |
| Cloth | step/concrete | 0.27 | 1.70 | 85 ms |
| Wet hit | splash | 0.23 | 1.60 | 117 ms |
| Human | burn-scream-m | 0.32 | 1.03 | 390 ms |
| Infected | drown-scream | 0.35 | 0.65 | 480 ms |
| First substantial landing | bat-hit | 0.57 | 0.67 | 210 ms |
| Wet sole | water-pop | 0.22 | 0.85 | 140 ms |
| Landed drop | water-pop | 0.095 | 1.68 | 74 ms |
| Loose piece | splash | 0.17 | 0.87 | 170 ms |

The existing recordings supply short, filtered excerpts. Seeds select takes independently of ordinary gameplay sounds. Unavailable buffers stay silent. A late load never replays an earlier hit. Each life has a 100 ms impact interval and a 2 s vocal interval. Death and conversion stop the living voice. Each scene admits at most two landed drops per rolling second. A wet step requires a printed sole. The fall sound reads existing trunk contact impulses once and excludes cached poses and falls already covered by car, crush or splat audio. The cloth layer is a shortened concrete footfall. The rasp uses a slowed vocal. Their fit alongside normal gameplay is a listening decision.

[Listen to the eight-second stereo recording](screenshots/gore-release/spatial.webm) or [inspect the channel peaks](screenshots/gore-release/spatial.json). This is the isolated High mixer before its output limiter, with the actual manifest and a fixed listener. Game FX mute and a source 33 m away both produced zero signal. At 0.76 s the human on the left peaked at 0.247 left and 0.106 right. At 1.86 s the infected on the right peaked at 0.142 left and 0.332 right. Listen for the centered landing at 3.07 s, alternating soles and drops, one loose landing, then the indoor hit at 6.67 s. I checked the recording and the channel readings. The drops are quieter than the footfalls, though the two share a similar attack. This probe triggers the mix directly. The gameplay and unit tests check the event wiring.

## Reproduction

Use Node 22 and pnpm 10.28. Run `pnpm assets` and start the client with `pnpm --filter @game/client exec vite --host 127.0.0.1 --port 5173`. Use a local installation of Chrome. The benchmark, churn and live capture scripts each start their own game server. The viewer capture needs only Vite. Set `GORE_HOST` for a different client port. Run these commands separately. The capture commands overwrite the corresponding evidence files.

```sh
pnpm --filter @game/server exec tsx ../../perf/gore-benchmark.ts
pnpm --filter @game/server exec tsx ../../perf/gore-churn.ts
BASELINE=1 pnpm --filter @game/server exec tsx ../../perf/gore-churn.ts
pnpm --filter @game/server exec tsx ../../perf/gore-capture.ts
LIVE=1 pnpm --filter @game/server exec tsx ../../perf/gore-capture.ts
```

For interactive comparison, open [the paired viewer](http://127.0.0.1:5173/damage-review.html?damagePreview=1&gore=extreme&region=abdomen) and switch between Original hits and Preview hits. The optional `night`, `shirt=light`, `shallow`, and `angle=side` or `angle=overhead` parameters select repeatable views. Only automation should set `capture=30` or `capture=60`, which steps the review manually. Re-entering the game never requires these controls.

## What to look for

The [capture directory](screenshots/gore-release/) contains graphic injury imagery. In each row compare the same camera and lighting. Each gameplay pair shares a room, with one human and one converted-look infected actor on a crosswalk. The server publishes a fixed cast and three impacts per actor. Both clients must report the same six raw hits. The game clips use actual presentation timing on Medium. The viewer isolates the same outfit twice on High, with no HUD. Its clips sample a 60 Hz fall at 15 fps, with separate full-rate clips for the motion review. Viewer night uses a cool fill and a warm key. The street scenes use the in-game clock. Street lighting at night gives low contrast, particularly at play distance. The controlled viewer provides a clearer second look at the motion. I reviewed sampled frames from the recordings. The viewer captures precede the final mesh cache optimization, which has a matching geometry test. The live game recordings include the optimization.

| View | Game | Silent viewer | Preview stills |
| --- | --- | --- | --- |
| Day, play distance | [Before](screenshots/gore-release/game-day-play-baseline.webp) · [After](screenshots/gore-release/game-day-play-preview.webp) | [Before](screenshots/gore-release/day-play-baseline.webp) · [After](screenshots/gore-release/day-play-preview.webp) | [impact](screenshots/gore-release/day-play-preview-hit.jpg) · [0.3 s](screenshots/gore-release/day-play-preview-300ms.jpg) · [2 s](screenshots/gore-release/day-play-preview-2s.jpg) · [8 s](screenshots/gore-release/day-play-preview-8s.jpg) |
| Day, 2 m | [Before](screenshots/gore-release/game-day-close-baseline.webp) · [After](screenshots/gore-release/game-day-close-preview.webp) | [Before](screenshots/gore-release/day-close-baseline.webp) · [After](screenshots/gore-release/day-close-preview.webp) | [impact](screenshots/gore-release/day-close-preview-hit.jpg) · [0.3 s](screenshots/gore-release/day-close-preview-300ms.jpg) · [2 s](screenshots/gore-release/day-close-preview-2s.jpg) · [8 s](screenshots/gore-release/day-close-preview-8s.jpg) |
| Night, play distance | [Before](screenshots/gore-release/game-night-play-baseline.webp) · [After](screenshots/gore-release/game-night-play-preview.webp) | [Before](screenshots/gore-release/night-play-baseline.webp) · [After](screenshots/gore-release/night-play-preview.webp) | [impact](screenshots/gore-release/night-play-preview-hit.jpg) · [0.3 s](screenshots/gore-release/night-play-preview-300ms.jpg) · [2 s](screenshots/gore-release/night-play-preview-2s.jpg) · [8 s](screenshots/gore-release/night-play-preview-8s.jpg) |
| Night, 2 m | [Before](screenshots/gore-release/game-night-close-baseline.webp) · [After](screenshots/gore-release/game-night-close-preview.webp) | [Before](screenshots/gore-release/night-close-baseline.webp) · [After](screenshots/gore-release/night-close-preview.webp) | [impact](screenshots/gore-release/night-close-preview-hit.jpg) · [0.3 s](screenshots/gore-release/night-close-preview-300ms.jpg) · [2 s](screenshots/gore-release/night-close-preview-2s.jpg) · [8 s](screenshots/gore-release/night-close-preview-8s.jpg) |

Matching baseline stills are alongside each set. The [side view at 30 fps](screenshots/gore-release/side-30.webp) and [60 fps](screenshots/gore-release/side-60.webp) show the different backward rotations. The [overhead view at 30 fps](screenshots/gore-release/overhead-30.webp) and [60 fps](screenshots/gore-release/overhead-60.webp) show the attachment and the piece beside the hip. At 8 s each Extreme actor had one release, 12 points and a sleeping assembly. The hand and hip partially obscure the opening during the roll. In the sampled frames I saw no upright snap, repeated release or persistent motion at rest. These clips cover the representative pair. They cannot rule out every transient intersection or fit issue on other outfits.

- Compare [light cloth](screenshots/gore-release/light.jpg), [dark cloth](screenshots/gore-release/dark.jpg) and [exposed skin](screenshots/gore-release/skin.jpg).
- Follow the [approach](screenshots/gore-release/car-0.jpg), [crossing](screenshots/gore-release/car-1.jpg) and [tire tracks](screenshots/gore-release/car-2.jpg). Check the [glass mark and door print](screenshots/gore-release/glass.jpg) independently.
- Review [sand](screenshots/gore-release/sand.jpg), [shallow water](screenshots/gore-release/shallow.jpg), [open water](screenshots/gore-release/water.jpg), [raised deck](screenshots/gore-release/deck.jpg) and [overlap](screenshots/gore-release/overlap.jpg). These are controlled receivers with the game effects. The shallow fixture has 12 cm of water over sand.
- WebGPU [near](screenshots/gore-release/webgpu-near.jpg), [far](screenshots/gore-release/webgpu-far.jpg), [back](screenshots/gore-release/webgpu-back.jpg) and WebGL2 [near](screenshots/gore-release/webgl-near.jpg), [far](screenshots/gore-release/webgl-far.jpg), [back](screenshots/gore-release/webgl-back.jpg) each counted 2 → 0 → 2 assemblies. The automated fall and distance tests also check for replay on re-entry.

## Multiplayer and sound checks

Two real WebGL2 clients joined a local zombie room on Medium. The room scripted four actors over its normal snapshot and role channels. This isolates the presentation from AI choices. A separate existing scenario uses live input and targeting. Both clients saw the same seated reaction, conversion, movement, injured crawler, intact Mire, fall and respawn at equal ticks. The HUD flashed for both shooters. Off had zero cabin blood, wound records, added sounds and spill assemblies. Full and Extreme showed the attached state. Only Extreme released a piece. The muted Extreme client still presented the injury. A reconnect created a new event generation with zero past hits replayed.

| Pair | Join, movement and fall ticks | Confirmed raw hits | Group ticks | Full sound peak |
| --- | --- | ---: | --- | ---: |
| Full and Off | 629, 663, 715 | 8 | 675, 689 | 3 |
| Full and Extreme | 527, 561, 609 | 8 | 565, 581 | 3 |

Each four-hit group reported target 31003, first index 0, torso region 0 and a large impact. The parity assertion filters incidental NPC hits outside this recording. It compares raw hits, grouped events and authoritative state. Interpolation and particle positions can vary. The matched viewer and its automated tests cover fitted patch placement.

## Verification on the worktree

- Node 22.24.0 and pnpm 10.28.0. The asset credits check, 261-model asset build, client production build, workspace typecheck and lint passed. A separate strict TypeScript check of the Playwright and benchmark files passed. All audio comes from existing manifest IDs. The manifest supplied four impact, eight concrete, six human, three rasp, four landing and two each of splash and water-pop takes.
- All 207 focused Vitest checks passed across 16 files. They include all 12 content and quality pairs, contact timing, missing samples, channel-specific take history, support clipping, oversubscription, body cleanup and replay. A mesh regression compares the live positions, colors, indices and normals against a fresh mesh using Three’s normal calculation through a moving pose, a release, a compact pose and reuse.
- The local workspace run used `pnpm test --maxWorkers=3` and overlapped edits and browser work. It reported 6,366 passed, 15 skipped and eight failures. A fresh single-worker run of those eight passed the six timeouts and the new Low batching case. The unchanged `poly-topple.test.ts` checksum reproduced locally, with 3799376584 observed and 2250498857 expected. No checksum or timeout was changed.
- The scoped browser runs used `pnpm e2e --trace off` with one worker and a local config selecting native Chrome. All 12 gore tests, six lobby tests and the existing audio test passed across the runs. One initial browser-context setup timeout passed on retry. The final parity run included master mute and loaded audio. The full browser suite is still outstanding.
- The production check used the asset and client build steps from `pnpm perf:client` and its Playwright config with the same native Chrome override. All six `slice.spec.ts` checks and the lazy-manifest check passed. Four Miami district entry checks failed. Both tiers at Ocean Drive and Brickell loaded `/game-assets/miami/map.3ff2a66a15.bin`, which the initial binary allowlist in [miami-districts.spec.ts](../perf/miami-districts.spec.ts#L190) rejects. The map exists. This branch changes neither that allowlist nor the map loader. These production checks used the ordinary game path. The preview measurements below exercise the new effects.

| Production spawn | First download | Noon draws / triangles | Night draws / triangles | Texture MB |
| --- | ---: | ---: | ---: | ---: |
| Low | 9.30 MB | 217 / 745,118 | 224 / 740,115 | 160.5 |
| Medium | 13.92 MB | 550 / 1,947,546 | 567 / 1,987,660 | 443.4 |

Low stayed below 270 spawn draws. The production crash and collapse soak grew by 1.89 MB. The streaming check unloaded all 38 cells. The production Miami core chunk was 110.35 kB, 40.35 kB gzip. This build preceded the final preview-only normal optimization.

## Stress and frame time

Apple M2 Pro, 32 GB, macOS 15.8.1, native Chrome 159.0.8154.58, WebGPU, 1280 × 720. The paired paths use the same development build with Extreme selected. The legacy path omits `damagePreview`. The candidate enables it. Each pair uses the same sinusoidal camera track at 14:00, eight ambient traffic vehicles and a repeating driven crossing. The camera and hit sequence follow the same timeline. The ambient traffic simulation can be at a different tick after warmup. The fixture scripts the server snapshot cast and shot stream. It exercises the normal socket, codec, rendering and tier admission limits. It does not time AI decisions or force 32 detailed bodies.

The final runs warm loaded cells with `drawAll()`, wait 10 s and then measure 60 s. Each run has 10 s of idle, 15 s with two actors and 35 s with 32, including four conversions, cycles of six deaths and respawns, moving actors and persistent deposits. Both paths receive 792 raw hits per run. The second pair reverses order. Times are browser animation frame intervals, including refresh-rate quantization. The `firstSecondMs` and `firstInjuryMs` fields in the raw results give the worst frame in the opening second of each scene and in the first second of each injury sequence. A separate Chrome session ran the legacy churn control concurrently from partway through the first Low run. Other workloads on the Mac were not controlled.

The first pass ran under heavier load, with some overlapping capture and test work. Median run p95 in milliseconds was 16.7 → 16.7 on Low, 16.8 → 33.4 on Medium and 33.4 → 50.0 on High. The Low crowd peak went from 218 to 219 draws. A CPU profile put 21.6% of samples inside the spill surface draw. The final implementation reuses static color and index data, updates normals only over the live geometry, limits pool painting to verified reach and shares one Low draw between pools and landed drops. The pool change produced identical pixels in 288 tile comparisons. The first pass spans tuning revisions and is retained for diagnosis. The [second pass](screenshots/gore-release/random-guests.json) had fixed effects but fresh guest profiles. The Low peak went from 217 to 219 draws and 168.96 to 169.59 MiB. This failed the zero-growth gates. [Inspecting a separate Low pair](screenshots/gore-release/low-diagnostic.json) revealed two different local player meshes. The preview guest wore glasses worth one draw and 698,876 bytes before the first hit. At the crowd peaks the two paths also drew different driver models. The preview used one fewer wound draw, one fewer ground draw and two fewer 21,840-byte wound textures in that diagnostic. The tables below use a new complete pass with the appearance of the local player and the drivers fixed. All earlier measurements remain available.

Each entry is median / p95 in milliseconds, taking the median of the three run values. [Final run data](screenshots/gore-release/runs.json) and [first pass](screenshots/gore-release/initial-runs.json) include every scene and first-use sample.

| Path | Idle | Pair | 32 actors | Full 60 s | Worst first injury | Worst frame |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Low legacy | 16.7 / 16.7 | 16.7 / 16.8 | 16.7 / 16.7 | 16.7 / 16.7 | 16.8 | 50 |
| Low preview | 16.7 / 16.7 | 16.7 / 16.8 | 16.7 / 16.7 | 16.7 / 16.7 | 16.8 | 50.1 |
| Medium legacy | 16.7 / 16.8 | 16.7 / 16.7 | 16.7 / 16.8 | 16.7 / 16.8 | 16.8 | 183.3 |
| Medium preview | 16.7 / 16.8 | 16.7 / 16.8 | 16.7 / 16.8 | 16.7 / 16.8 | 16.8 | 200 |
| High legacy | 16.7 / 16.8 | 16.7 / 16.8 | 16.7 / 33.4 | 16.7 / 33.4 | 50.1 | 233.4 |
| High preview | 16.7 / 16.8 | 16.7 / 33.3 | 16.7 / 33.4 | 16.7 / 33.4 | 50.1 | 233.3 |

High held the full-run p95 at 33.4 ms, but all three High two-actor scenes regressed from 16.8 to 33.3 ms at p95. Across the full minute, the median number of presented frames divided by 60 fell from 51.63 to 48.22 fps. In the crowd it fell from 47.71 to 42.60 fps, dividing by 35 seconds. The refresh interval can hide a change in the number of missed frames when looking at one percentile. Profile the paired High scene again before release. The Medium worst frame also rose from 183.3 to 200 ms.

These are complete scene peaks across all three runs, on the legacy path → preview. Texture values are MiB. The relative p95 allowances are +0.5, +1.0 and +1.5 ms. The extra draw limits are 0, 8 and 16. The extra texture limits are 0, 8 and 16 MiB. A baseline miss allows no further regression on that metric.

| Tier | Δ p95 (ms) | Draws | Triangles | Texture MiB | Δ draws | Δ MiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Low | +0.0 | 220 → 220 | 681,021 → 680,977 | 168.96 → 168.92 | +0 | -0.042 |
| Medium | +0.0 | 688 → 642 | 2,323,819 → 2,338,814 | 419.98 → 421.27 | -46 | +1.286 |
| High | +0.0 | 1,418 → 1,346 | 6,455,211 → 6,477,947 | 854.80 → 857.59 | -72 | +2.786 |

The absolute goals are <300 draws and <800,000 triangles at 33 ms on Low and <800 draws and <3,000,000 triangles at 16.7 ms with p95 <20 ms on Medium. See the separate production spawn check above. The browser timings include scene changes, loading and frame scheduling.

These pairs separate the Low idle cost from later uploads. The full-scene limit still applies.

| Low run | Idle draws | Crowd draws | Idle texture bytes | Crowd texture bytes | Increase since idle in bytes |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1 | 194 → 194 | 220 → 220 | 167,321,034 → 167,321,034 | 177,168,961 → 177,125,281 | 9,847,927 → 9,804,247 |
| 2 | 194 → 194 | 220 → 220 | 163,127,778 → 167,321,034 | 172,975,705 → 168,740,631 | 9,847,927 → 1,419,597 |
| 3 | 194 → 194 | 219 → 220 | 167,321,034 → 167,321,034 | 177,168,961 → 177,125,281 | 9,847,927 → 9,804,247 |

Low peaked at 220 draws on both paths. In pair three the preview used one more draw than its particular baseline run. Texture peak decreased by 43,680 bytes across the pass. The fitted Low material computes its grain in the shader and uses no new noise texture. This comparison helps isolate the effect of streaming. It does not override the raw whole-scene result.

The following are independent preview peaks. Eligible counts include supported attached and released states. The actual resident assemblies remain capped. Combined decals include transfers.

| Tier | Drawn actors | Wounds | Pools | Combined decals | Drops | Falling | Pending hits | Voices |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Low | 6 | 8 | 4 | 24 | 16 | 11 | 26 | 1 |
| Medium | 12 | 15 | 16 | 96 | 48 | 24 | 20 | 3 |
| High | 16 | 22 | 37 | 256 | 123 | 39 | 16 | 5 |

| Tier | Detailed bodies / patches | Eligible | Assemblies | Loose | Points | Releases per life | Queries | Transfers |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Low | 0 / 0 | 6 | 0 | 0 | 0 | 0 | 0 | 0 |
| Medium | 3 / 3 | 14 | 2 | 1 | 24 | 1 | 12 | 0 |
| High | 6 / 6 | 18 | 4 | 1 | 48 | 1 | 24 | 0 |

No transfer mark was visible in the final timed crowd samples. The crowd exhausted the shared query allowance on Medium and High. Separate deterministic transfer tests fill the 32 and 80 mark limits, simultaneously saturate the shared 96 and 256 decal limits, and remove the invalidated supports. The drop test submits 70 drops and verifies 64 landings with six skipped.

## Thirty-minute room churn

The same Medium Extreme tab at 960 × 540 alternates between two rooms every 150 s. Eight actors take three rounds of impacts, die, respawn and stream out and back in on each cycle. Each preview switch checks the old world for zero tracked lives, groups, wounds, pending hits, sources, falling drops, sound owners, voices and assemblies. Chrome garbage collection precedes every sample. The 5% limit compares the five-minute and thirty-minute JavaScript heap samples. Backing storage is a separate counter.

Before cleanup, [the interrupted run](screenshots/gore-release/before-cleanup.json) grew from 192.30 MB at five minutes to 262.14 MB at ten. A global keyboard listener and a renderer device-loss callback retained world closures. Teardown now disposes the market UI and restores the renderer callback. [The first complete run](screenshots/gore-release/first-churn.json) grew 6.39%. A separate four-exit heap snapshot found no retained DamagePreview, DamageSounds, GameAudio, Wounds, Gore or Ragdolls instances. One renderer and one scene remained reachable through Three shader objects.

[The preview run](screenshots/gore-release/room-switches.json) completed 236 cycles and 11 switches. Its heap change was **+7.06%**. The final memory assertion failed. The cleanup assertions passed on all exits. [The legacy control](screenshots/gore-release/legacy-churn.json) used the same transitions on this branch without the preview and completed 238 cycles with heap change **+9.16%**. Both exceeded 5%. The preview used 22.61 MB more heap at five minutes and 21.33 MB more at thirty. The two runs used separate sessions with their own persistent guest appearances.

| Time | Legacy heap MB | Preview heap MB | Backing MB | Geometries | Textures | Programs | Render targets |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 5 min | 136.84 | 159.46 | 568.40 | 397 | 204 | 288 | 22 |
| 10 min | 143.89 | 164.55 | 577.49 | 397 | 204 | 287 | 22 |
| 15 min | 144.65 | 167.10 | 577.45 | 397 | 204 | 287 | 22 |
| 20 min | 145.94 | 169.51 | 577.41 | 397 | 204 | 289 | 22 |
| 25 min | 149.11 | 170.71 | 568.47 | 397 | 204 | 287 | 22 |
| 30 min | 149.37 | 170.71 | 568.44 | 397 | 204 | 287 | 22 |

The remaining columns after the two heap measurements describe the preview. All heap and backing values use decimal MB. In a separate faster diagnostic, I captured [heap summaries after two and twelve exits](screenshots/gore-release/heap-comparison.json) in the lobby. Both had zero retained instances of the tracked damage, wounds, ragdoll and audio controllers, with one WebGPU renderer and two Three scenes. The code category grew 9.05 MB, including 6.12 MB of instruction streams. Object self-size grew 0.042 MB. The browser also recorded more native network resource entries. These snapshots suggest compiled code contributes to the change. They do not prove the cause of the full 30-minute growth. The limit uses the unadjusted heap.
