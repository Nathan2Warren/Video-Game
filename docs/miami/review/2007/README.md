# Miami tower windows at night · Phase 3

**Matt approved Phase 3 on December 17, 2026.** · [#2007](https://github.com/BigOleHealz/Video-Game/issues/2007) · [series tracker](https://github.com/BigOleHealz/Video-Game/issues/2008) · [live Bayfront at 22:00](https://goytheftauto.live/?at=bayfront-skyline&time=22) · [live Panorama](https://goytheftauto.live/?at=panorama-tower&time=22)

**Left** is the pre-series lighting. **Right** is the merged lighting through [#2054](https://github.com/BigOleHealz/Video-Game/pull/2054). Both columns show the same local city build. The live links follow deployment and do not set the fixed camera.

![Downtown at 22:00 on Medium, pre-series on the left and shipped on the right](medium-flight.png)

Open a pair at full size. Start at the amber Freedom Tower left of centre, then compare the two towers on the right. The rounded façade has scattered warm and neutral pockets with dark floors between them. On the narrower braced façade, the lit panes form shorter, quieter groups. The distant massing still has blank walls.

## Fixed cameras

Both copies use clear weather, a 60° vertical field of view and device scale 1. Low and Medium are 1280 × 720 per side. The phone-sized view is 844 × 390 Low on the Mac. High is 1280 × 720. The full-screen pairs have no grading or crop. Flight views at 22:00 are PNG. The other full frames use JPEG at quality 93 with 4:4:4 colour. Small differences in guests, fountains, sky and water are possible.

The matched eye and target in packet-local metres are `[-5510,49,-1065, -5846,97,-722]`. After the one translation from [frame.ts](../../../../packages/shared/src/world/miami/frame.ts) they are `[-1010,49,-9253, -1346,97,-8910]` in world metres. The game uses `__game.view` for this target. The Bayfront fountain view uses `[-5334.7,2.5,67.6, -5369.7,9.3,61.6]`. The other names refer to [shaft-shots.mjs](../../../../tools/miami/shaft-shots.mjs). The HUD and traffic are hidden, with Miami and the view built before capture.

| Camera | Low 22:00 | Medium 22:00 | Low 14:00 | Medium 14:00 |
|---|---|---|---|---|
| Downtown flight | [Low pair](low-flight.png) | [Medium pair](medium-flight.png) | [Low pair](low-flight-day.jpg) | [Medium pair](medium-flight-day.jpg) |
| `balcony-panorama-street` | [Low pair](low-balcony-panorama-street.jpg) | [Medium pair](medium-balcony-panorama-street.jpg) | [Low pair](low-balcony-panorama-street-day.jpg) | [Medium pair](medium-balcony-panorama-street-day.jpg) |
| `balcony-panorama-bay` | [Low pair](low-balcony-panorama-bay.jpg) | [Medium pair](medium-balcony-panorama-bay.jpg) | — | — |
| `curtain-830-brickell-street` | [Low pair](low-curtain-830-brickell-street.jpg) | [Medium pair](medium-curtain-830-brickell-street.jpg) | [Low pair](low-curtain-830-brickell-street-day.jpg) | [Medium pair](medium-curtain-830-brickell-street-day.jpg) |
| `curtain-830-brickell-bay` | [Low pair](low-curtain-830-brickell-bay.jpg) | [Medium pair](medium-curtain-830-brickell-bay.jpg) | — | — |
| `hotel-four-seasons-street` | [Low pair](low-hotel-four-seasons-street.jpg) | [Medium pair](medium-hotel-four-seasons-street.jpg) | [Low pair](low-hotel-four-seasons-street-day.jpg) | [Medium pair](medium-hotel-four-seasons-street-day.jpg) |
| `hotel-four-seasons-bay` | [Low pair](low-hotel-four-seasons-bay.jpg) | [Medium pair](medium-hotel-four-seasons-bay.jpg) | — | — |
| `punched-villa-regina-street` | [Low pair](low-punched-villa-regina-street.jpg) | [Medium pair](medium-punched-villa-regina-street.jpg) | [Low pair](low-punched-villa-regina-street-day.jpg) | [Medium pair](medium-punched-villa-regina-street-day.jpg) |
| `fins-one-miami-bay` | [Low pair](low-fins-one-miami-bay.jpg) | [Medium pair](medium-fins-one-miami-bay.jpg) | [Low pair](low-fins-one-miami-bay-day.jpg) | [Medium pair](medium-fins-one-miami-bay-day.jpg) |
| `bay-wide-air` | [Low pair](low-bay-wide-air.jpg) | [Medium pair](medium-bay-wide-air.jpg) | — | — |
| `bay-skyline` | [Low pair](low-bay-skyline.jpg) | [Medium pair](medium-bay-skyline.jpg) | — | — |
| Bayfront fountain | [Low pair](low-bayfront.jpg) | [Medium pair](medium-bayfront.jpg) | — | — |

Extra Downtown pairs show [phone Low at night](phone-flight.png), [phone Low by day](phone-flight-day.jpg), [High at night](high-flight.png) and [High by day](high-flight-day.jpg).

### Street and near-glass detail

Each row is a 540 × 260 native-pixel crop per side on Medium. From top to bottom, Panorama, 830 Brickell and Four Seasons. The street view under Panorama looks up along the underside of the slabs. It shows obstruction well and gives little information about the rooms. At 830 Brickell, the corner has a long broken band of office lighting. The hotel has a more regular window grid and smaller pools of light.

![Facades from street level](street.png)

The closer views show a pool extending behind a glass rail, rows of office lights and differently shaded hotel rooms. The room choices themselves change between the two lighting versions. Track a room within one version when checking stability.

![Balcony, office and hotel from up close](rooms.png)

The near cameras in packet-local metres are `[-5826,106.1,1326.8, -5840.8,106.1,1323.4]`, `[-6023,68,999, -6044,75,995]` and `[-6023,84,1813, -6020,84,1796]`.

## Tracking a single room

[Watch the matched sideways pan, fast pass and climb](room-movement.webp) · [Watch dusk, dawn and a daylight pan](twilight.webp) · [Watch Panorama and One Miami recede and return](distance.webp)

These loops use native 420 × 260 centre crops sampled from gameplay on Medium WebGPU. The first loop compares both builds at identical camera steps. The other two show the shipped material. The loops use evenly spaced frames and deliberately pause at the ends. Use the timed runs below to judge speed.

![Shipped room, panning across it in the first row and climbing past it in the second](room-track.png)

The target room is at `[-5842.4,107.8,1330.3]` from `[-5827.6,107.8,1333.7]` in packet-local metres. At 22:00 the ceiling light comes into view from below. As the camera rises, the slab hides the ceiling and a pool appears on the floor. The three panes and the darker wall at their edge stay together. On Medium the same room fades in during the 16:30–20:30 sweep and out at 04:30–08:30. The 14:00 pan has no bright pool.

![Same room on Medium at the start, on return from South Beach and after reloading](return.png)

The cameras follow normal streaming with no scene prebuild. Moving to South Beach removed Panorama from the detail group. The 420 × 260 night crop after returning to Panorama differed by at most one level per channel on Medium. On reloading, every byte of the crop matched. Neither change moved a lit room.

### Normal player flight

[Jetpack ascent and descent at Panorama](jetpack.jpg) shows 15 m, 48 m, 67 m and the return below 3 m on Medium. The player joined at `?at=panorama-tower&time=22`, activated the jetpack and flew with the normal follow camera, traffic and HUD. The fixed-view override was null. This route checks normal streaming separately from the scripted camera sweeps.

### Distance and streaming

Panorama and One Miami were both approached and left at height and from a 1.7 m street camera. The scripted paths start 85 m inside the tier’s cutoff and travel 300 m out and back in horizontal distance. They cross the last 30 m of the painted blend in both directions. The material blends by surface distance while the CPU tracks distance to tile bounds. A detail batch can remain loaded beyond the blend, then be freed and recreated on return.

| WebGPU tier | Blend (m) | Path (m) | Panorama out / back (m) | One Miami out / back (m) |
|---|---:|---:|---:|---:|
| Low | 210–240 | 155–455 | 344 / 285 | 388 / 334 |
| Medium | 370–400 | 315–615 | 504 / 445 | 556 / 504 |
| High | 570–600 | 515–815 | 713 / 655 | 756 / 704 |

The last two columns are the first sampled distances with the named detail batch absent outbound and present inbound. The same switches were observed at street height. Street sightlines can be obstructed, so the aerial pass is the clearer visual check. Each path used 97 camera steps. No room pattern reset was apparent on the return.

The scripted sweeps ran on both versions at Medium and on the shipped version at Low and High. Low resumed in a second client for the skyline, tile return and reload after a shared-machine pause. The shipped WebGL2 Low repeat covered pan, pass, climb, dusk, dawn, 14:00 and return. All four shipped reload crops matched their starting rooms exactly. The largest channel difference after a tile return was 1/255. The normal jetpack climb reached at least 67 m and came back below 3 m on all three WebGPU tiers.

### What still stands out

The biggest visual change in the close views is the view through balcony glass. Light stays behind the solid slab and the upper cap. Straight below Panorama, most of that interior is already hidden. From the bay, One Miami’s exterior fins still change contrast as detail geometry gives way to painted fins. [The Phase 2b comparison](https://github.com/BigOleHealz/Video-Game/pull/2054) saw this on both sides of that change. It remains visible in this review. At skyline distance on Low, some towers have only a dark silhouette. No changes to exterior finishes, distant shells or crowns were made for this packet.

**High has a visible transition issue on both versions.** In a separate test, each build started at 22:00 with no pending shaders. The camera stayed on the same balcony. Dusk and dawn each advanced four game hours in 3.5 seconds. At 19:42 the wall briefly gave way to the horizon with 409 builds pending on the control and 413 on the shipped version. The wall was back by 20:30. This happened again around 06:42. The light-key counter advanced twice during each sweep on both builds. This test does not establish whether the problem occurs at the normal speed of the day cycle.

[High comparison at 19:18, 19:42, 20:30, 06:42 and 07:12](high-twilight.png) · Control on the left and shipped on the right.

### Backend coverage and capture limits

- The main matrix uses real WebGPU. In all, 62 pairs passed checks on both sides for the camera and target, dimensions, tier, backend, clear weather, time, active tower shafts, no pending shader builds and no light-key changes. The linked matrix focuses on the named views and daylight controls. Extra close, above, below and oblique frames were kept locally.
- A separate hardware WebGL2 run on ANGLE Metal checked 28 pairs. These covered Downtown, near Panorama, the three street views, Villa Regina street and One Miami bay at both hours on Low and Medium. See the [Low flight](webgl-low-flight.jpg), [Medium flight](webgl-medium-flight.jpg) and [balcony at both hours](webgl-balcony.png). The latter shows Low night and day followed by Medium night and day. The WebGPU matrix supplies the additional bay, aerial, High and phone views.
- On High, jumping directly from 22:00 to 14:00 in the fixed view triggered two light-key changes **on each build**. [The initial pair](high-switch.jpg) caught the scene rebuilding. At the first snapshot, the control reported 35 redraws and the shipped version 56 redraws and 322 pending builds. The first separate daytime attempt returned a blank control frame. The published High day pair comes from two further fresh 14:00 joins after settling. The cause remains unresolved. The 22:00 cost runs use no time switches.
- The guest avatar can overlap the left edge of the Bayfront fountain view. The initial player loading screen was still present in some early jetpack captures, including High at 15 m. The flight sheet uses the visible Medium route.

## Frame cost on Apple M2 Pro

Each cell shows the median / p95 **rendered-frame interval** in milliseconds. Pooled values use all intervals from the three 30-second runs per side. The time is measured end to end, including browser and CPU work. It cannot isolate GPU execution.

| View | Control (ms) | Shipped (ms) | p95 change (ms) |
|---|---:|---:|---:|
| Low 844 × 390 · Downtown | 4.2 / 5.6 | 4.4 / 5.9 | +0.3 |
| Low 844 × 390 · balcony | 4.6 / 5.9 | 5.0 / 6.4 | +0.5 |
| Medium 1280 × 720 · Downtown | 10.5 / 14.7 | 10.4 / 15.2 | +0.5 |
| Medium 1280 × 720 · balcony | 9.4 / 13.4 | 9.0 / 12.3 | -1.1 |

Both flight p95 changes are below the Phase 1 reference of +1 ms. Low balcony is the clearest remaining cost risk. Two of three shipped p95 runs are above the whole control range, and the earlier #2054 comparison also rose by 0.5 ms there. The maximum draw and triangle counts at that camera stayed the same between the new samples, with no scaling or recorded shader builds. The test cannot separate the extra shading from shared machine load. Treat the Medium balcony decrease cautiously given the spread of the three controls.

| View | Build | Run 1 | Run 2 | Run 3 | Intervals | Worst (ms) | Over 50 ms |
|---|---|---:|---:|---:|---:|---:|---:|
| Low Downtown | Control | 4.5 / 5.8 | 4.4 / 5.7 | 3.9 / 5.2 | 20,644 | 22.9 | 0 |
| Low Downtown | Shipped | 4.6 / 6.1 | 4.4 / 5.8 | 4.2 / 5.5 | 19,811 | 23.3 | 0 |
| Low balcony | Control | 4.7 / 6.0 | 4.7 / 6.0 | 4.6 / 5.8 | 18,972 | 19.7 | 0 |
| Low balcony | Shipped | 4.7 / 5.9 | 5.1 / 6.7 | 5.1 / 6.5 | 17,820 | 16.3 | 0 |
| Medium Downtown | Control | 11.3 / 15.2 | 10.2 / 13.9 | 10.5 / 14.4 | 8,093 | 42.5 | 0 |
| Medium Downtown | Shipped | 10.9 / 15.7 | 10.5 / 14.7 | 10.1 / 14.0 | 8,039 | 34.7 | 0 |
| Medium balcony | Control | 10.3 / 14.1 | 9.0 / 12.0 | 9.0 / 12.4 | 8,987 | 37.6 | 0 |
| Medium balcony | Shipped | 8.9 / 12.2 | 9.2 / 12.2 | 9.0 / 12.5 | 9,386 | 31.5 | 0 |

- Chromium 153 on Apple M2 Pro, hardware WebGPU (Apple Metal 3), one local browser worker. Clear 22:00 with the same matched Downtown and near Panorama cameras as the stills. Each profile ran control then shipped, repeated three times. Both views ran in each new client with a separate 10-second warm-up after settling. Traffic and HUD hidden.
- Frame limiter and GPU vsync disabled. Intervals use `performance.now()` only when `__game.framesDrawn` advances. Nearest-rank median and p95. Scale stayed at 1 throughout every sample. The phone layout uses the same desktop GPU. No physical phone or WebGL timing claim.
- The only logged shader builds during the 24 samples were for `police-lights` on all three Medium control flights. Each had three builds, peaking at 3.4, 3.5 and 3.8 ms of main-thread time respectively. No shader redraws, light-set changes or window compilation stalls were recorded in those samples. A long frame cannot be attributed to a specific cause from these counters alone. No intervals discarded.

## Production budgets

Both [Miami Low tests](../../../../perf/slice.spec.ts) passed on a production client build. Every heading was below 270 draws and 800,000 triangles. These values are each heading’s worst observed draw count / triangle count at 21:30. The two maxima can come from different frames.

| Place | Ahead | Left | Behind | Right |
|---|---:|---:|---:|---:|
| [Brickell Avenue](https://goytheftauto.live/?at=brickell-ave&time=21.5) | 180 / 463,906 | 185 / 402,545 | 153 / 357,160 | 144 / 317,954 |
| [Ocean Drive](https://goytheftauto.live/?at=ocean-drive&time=21.5) | 170 / 660,938 | 152 / 497,387 | 132 / 486,194 | 82 / 264,540 |

The production checks used one Playwright worker, an unchanged copy of the spec and a local ports module. The full-size drawing buffer was restored after each warm-up. The budget applies to these two positions, distinct from the free cameras above.

## Which builds are compared

All new comparisons use city build [2655d5941](https://github.com/BigOleHealz/Video-Game/tree/2655d5941ad3b82bfd485fbd0ed845ab4e83e800) from 17 December 2026. It includes [#2004](https://github.com/BigOleHealz/Video-Game/pull/2004), [#2044](https://github.com/BigOleHealz/Video-Game/pull/2044) and [#2054](https://github.com/BigOleHealz/Video-Game/pull/2054). The comparison isolates their combined runtime difference. A local Vite loader served these three control files for the left column only. Their Git blob IDs were verified after applying the three inverse diffs to temporary copies. No historical road, building, asset or server changes are mixed into the comparison.

| File under `packages/client/src/miami` | Control source · blob | Shipped blob |
|---|---|---|
| [shaft-view.ts](https://github.com/BigOleHealz/Video-Game/blob/321cb2beb9cb4b1ced58329eb0fd11d1a370cecc/packages/client/src/miami/shaft-view.ts) | Before #2004, `321cb2beb` · `502ce1493` | `6d01b5ecd` |
| [shaft-kit.ts](https://github.com/BigOleHealz/Video-Game/blob/e549ff6e17accbb9747569c3fcee937da7b41cb5/packages/client/src/miami/shaft-kit.ts) | Before #2054, `e549ff6e1` · `e8ae319f7` | `dcf3dcca4` |
| [vizcayne-facade.ts](https://github.com/BigOleHealz/Video-Game/blob/e549ff6e17accbb9747569c3fcee937da7b41cb5/packages/client/src/miami/vizcayne-facade.ts) | Before #2054, `e549ff6e1` · `5492e0041` | `880ae7fcc` |

The last two files move together because the detail UV stride changed in #2054. The shipped skin still uses seven attributes, one skin mesh and at most one nearby detail mesh per tile. The four detail buffers include an extra eight bytes per detail vertex from #2054. This packet adds no runtime files. Crowns [#1423](https://github.com/BigOleHealz/Video-Game/issues/1423) and distant baked windows [#1424](https://github.com/BigOleHealz/Video-Game/issues/1424) remain separate.

### Material checks

Both [browser regressions](../../../../e2e/miami-window-light.spec.ts) passed. Additional local WebGL2 checks rendered the real materials with controlled geometry and light strength.

- All 144 wall pairs at zero night strength matched pixel for pixel across four skins, three building uses, four seeds and three elevations. Every skin/use combination showed a difference at full night. A further 24 daytime comparisons matched across six slab thicknesses, solid and glass rails and two finishes.
- Sixteen mechanical levels across eight high-occupancy office seeds had zero emitted RGB in the sampled region. Adjacent occupied floors served as positive controls.
- Moving objects and reflections can differ in whole-scene pairs. The zero-strength pixel comparison applies to the isolated surfaces.

### Earlier incremental measurements

Recomputed from the earlier raw intervals. These are separate experiments with their own city snapshots, captured before the respective rebases. Their runtime changes survived those rebases. The numbers below are pooled median / p95 in milliseconds. Each row compares only the two versions named in its column, with the same camera and size within that test.

| Camera | #2044 · Phase 1 → Phase 2a | #2054 · Phase 2a → Phase 2b |
|---|---|---|
| Phone-sized Low flight | 5.4 / 7.1 → 5.3 / 7.0 | 4.6 / 6.4 → 4.6 / 6.4 |
| Phone-sized Low balcony | 5.5 / 7.5 → 5.5 / 7.6 | 4.8 / 6.6 → 5.2 / 7.1 |
| Medium flight | 11.5 / 17.2 → 11.4 / 16.7 | 11.6 / 17.5 → 11.6 / 17.1 |
| Medium balcony | 10.1 / 15.4 → 10.1 / 14.3 | 10.2 / 15.9 → 10.1 / 15.1 |

The second #2054 Low balcony candidate sample had **11 intervals over 50 ms in 5,575 frames**, peaking at **169.6 ms**. The cause remains unresolved. All those intervals are included above. The longest interval in the #2044 experiment was 40.4 ms. See the original [Phase 1 comparisons](https://github.com/BigOleHealz/Video-Game/pull/2004), [Phase 2a evidence](https://github.com/BigOleHealz/Video-Game/pull/2044) and [Phase 2b evidence](https://github.com/BigOleHealz/Video-Game/pull/2054) for the earlier views and runs.
