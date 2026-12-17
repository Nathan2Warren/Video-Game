# Ocean Drive crowd checks

[Ocean Drive at 22:00 with the debug crowd](https://goytheftauto.live/?at=ocean-drive-night&time=22&crowdtest=300&stats) · [Same view in normal play](https://goytheftauto.live/?at=ocean-drive-night&time=22)

These links address the live site after deployment. On this branch run `pnpm assets` and `pnpm dev`, then open [the local test](http://localhost:5173/?at=ocean-drive-night&time=22&crowdtest=300&stats). In ordinary play the renderer only receives the existing pedestrian snapshot. Venue anchors and night walkers are separate work.

## One real pedestrian crossing the boundary

The server's existing test option `PED_AT=4642,-8858,3.14` posts one civilian on the lawn. The test client joined at `?at=ocean-drive-night` without a crowd flag. On all four keyboard walks it approached by 8.9 m, stayed at 100 health and saw the same server ID 1023, initially instanced, then skinned. For the matched pictures the debug camera reduced the three-dimensional camera-to-feet distance by 4 cm across the inbound threshold. It aimed slightly left of the subject to keep the reticle clear. The civilian wears mustard trousers on the right of the reticle. The idle continues between frames.

| Quality | Backend | 14:00 instance → rig | 22:00 instance → rig |
| --- | --- | --- | --- |
| Low | WebGPU | [19.02 m](low-webgpu-14-before.jpg) → [18.98 m](low-webgpu-14-after.jpg) | [19.02 m](low-webgpu-22-before.jpg) → [18.98 m](low-webgpu-22-after.jpg) |
| Low | WebGL2 | [19.02 m](low-webgl-14-before.jpg) → [18.98 m](low-webgl-14-after.jpg) | [19.02 m](low-webgl-22-before.jpg) → [18.98 m](low-webgl-22-after.jpg) |
| Medium | WebGPU | [24.02 m](medium-webgpu-14-before.jpg) → [23.98 m](medium-webgpu-14-after.jpg) | [24.02 m](medium-webgpu-22-before.jpg) → [23.98 m](medium-webgpu-22-after.jpg) |
| Medium | WebGL2 | [24.02 m](medium-webgl-14-before.jpg) → [23.98 m](medium-webgl-14-after.jpg) | [24.02 m](medium-webgl-22-before.jpg) → [23.98 m](medium-webgl-22-after.jpg) |

All eight pairs had one drawn ID throughout, one instance before the swap and zero afterwards. The position lookup for attached effects matched the server coordinates on all 16 frames. No charge was detonated. Light key changes stayed at zero. The two-metre hysteresis band is centred on 20 m on Low and 25 m on Medium and High.

## Crowded view

The 300 candidates are a repeatable debug fixture. The renderer applies both its skinned allowance and its total cap. The existing production view and limits outside Miami are unchanged.

| Quality | Backend | Afternoon | Night |
| --- | --- | --- | --- |
| Low | WebGPU | [14:00](low-webgpu-14.jpg) | [22:00](low-webgpu-22.jpg) |
| Medium | WebGPU | [14:00](medium-webgpu-14.jpg) | [22:00](medium-webgpu-22.jpg) |
| Low | WebGL2 | [14:00](low-webgl-14.jpg) | [22:00](low-webgl-22.jpg) |
| Medium | WebGL2 | [14:00](medium-webgl-14.jpg) | [22:00](medium-webgl-22.jpg) |

## Reproduce the GPU resource check

After `pnpm assets`, open [Low](http://localhost:5173/crowd-bench.html?quality=low&batch) or [Medium](http://localhost:5173/crowd-bench.html?quality=medium&batch) on the local dev client. Add `&webgl` for the fallback. Keep the tab in front. Both original skinned passes run first. The extra pass uses the same 300 candidates with a zero skinned allowance and checks renderer counters before drawing, with the batch and after disposal. The empty scene has one fullscreen presentation triangle. The measured increment must be exactly one draw, one geometry and the expected number of triangles. Read `JSON.parse(document.querySelector('pre').dataset.report)` for the full result.

On both backends the Low tier added 40,000 submitted triangles with 50 instances. GPU texture bytes went from 25,037,747 to 31,425,459 and back to 25,037,747. Geometries went from 14 to 15 and back to 14. On Medium 120 instances added 180,000 triangles. Texture bytes went from 117,289,366 to 128,378,262 and back to 117,289,366. Geometries went from 92 to 93 and back to 92. These isolated counts exclude the main world's shadows, scenery and post-processing.

## Production measurements

One foreground Chromium page at a time at 1280 × 720 with WebGPU, 22:00, the normal player camera, after the South Beach build drained and 4.5 seconds of warm-up. Each p95 comes from the game's five-second `?stats` window, read 5.2 seconds apart. Each window contained 300 or 301 frames. Control kept the same 300 debug candidates and six skinned slots, with the batch entry withheld from the local manifest for that page only. All other downloads remained enabled.

| Quality | People | Instances | Scene draws | Max sampled triangles | Frame p95 in ms |
| --- | ---: | ---: | ---: | ---: | --- |
| Low control | 6 | 0 | 217 | 720,624 | 18.3 / 18.1 / 18.2 |
| Low | 50 | 44 | 219 | 755,758 | 18.1 / 18.2 / 18.3 |
| Medium | 120 | 108 | 458 | 2,124,646 | 18.2 / 18.2 / 17.8 |

The texture ledger charged 6,387,712 bytes to the Low batch and 11,088,896 of 538,039,297 total bytes to the Medium batch. Other streamed textures varied between page loads. The isolated check above measures the allocation and release on the same page. All three pages reported zero light key changes. These local timings establish the observed budget on the shared machine. They do not establish speed on other hardware or the cost of future server placement work.

[Low control](low-control-22.jpg) · [Normal Medium game without the debug crowd](medium-normal-22.jpg). The ordinary visit downloaded no crowd batch. The existing snapshot had people elsewhere in the world, with none in view here. The WebGL2 night samples measured 219 draws and 757,274 triangles on Low and 458 draws and 2,126,612 triangles on Medium. These are scene totals.

## Production download and existing Low views

The unmodified tests in `perf/slice.spec.ts` ran on a production build using one Chromium worker, Metal and isolated ports 51574 and 51575. The two first-download cases measured 9,106,529 bytes on Low and 13,789,251 on Medium. The two real Miami cases checked eight headings in total without the crowd flag. The highest draw count was 185 on Brickell Avenue and the highest triangle count was 660,938 on Ocean Drive. All four tests passed. The download and Low view cases, GPU resource checks and crowd timings were repeated with the officer and camera fixes. The server walks and single-pedestrian pairs above were captured after the 3D distance correction, before the final priority change for competing rigs.

## Full slots, changing camera height and mixed snapshots

A second, isolated test uses the real `PedestrianView`, cast and clips with fixed snapshots and simple lighting. No gameplay fire particles or ragdoll system run in this check. At the Miami origin of the fixture (4641, −8836), 5 or 11 closer civilians take all but one street rig. Two more, IDs 1023 and 1024, stand 5.25 m ahead, 0.75 m either side of centre. The camera moves 4 mm sideways and back, with animation time held at 7.013 seconds.

| Quality and backend | First → second → return | ID 1024 with the other rigs occupied | 45 m overhead |
| --- | --- | --- | --- |
| Low WebGPU | [first](occupied/low-webgpu-first.png) → [second](occupied/low-webgpu-second.png) → [third](occupied/low-webgpu-third.png) | [down](occupied/low-webgpu-down.png) · [burning](occupied/low-webgpu-burning.png) · [dead](occupied/low-webgpu-dead.png) | [high](occupied/low-webgpu-high.png) |
| Medium WebGPU | [first](occupied/medium-webgpu-first.png) → [second](occupied/medium-webgpu-second.png) → [third](occupied/medium-webgpu-third.png) | [down](occupied/medium-webgpu-down.png) · [burning](occupied/medium-webgpu-burning.png) · [dead](occupied/medium-webgpu-dead.png) | [high](occupied/medium-webgpu-high.png) |
| Low WebGL2 | [first](occupied/low-webgl-first.png) → [second](occupied/low-webgl-second.png) → [third](occupied/low-webgl-third.png) | [down](occupied/low-webgl-down.png) · [burning](occupied/low-webgl-burning.png) · [dead](occupied/low-webgl-dead.png) | [high](occupied/low-webgl-high.png) |
| Medium WebGL2 | [first](occupied/medium-webgl-first.png) → [second](occupied/medium-webgl-second.png) → [third](occupied/medium-webgl-third.png) | [down](occupied/medium-webgl-down.png) · [burning](occupied/medium-webgl-burning.png) · [dead](occupied/medium-webgl-dead.png) | [high](occupied/medium-webgl-high.png) |

- ID 1023 retains the final rig throughout the three near-tie frames. The native head and outfit persist when the other person needs that rig. A separate unit check moves a challenger clearly closer, then farther away, to verify a real change still wins.
- When ID 1024 is knocked down, burning or dead, both subjects remain visible. The target gets a rig and the previous holder becomes an instance. Counts hold at 7 on Low and 13 on Medium, including the frame before the replacement model finishes loading.
- Looking down from 45 m shows one instance and no rig on both quality levels.
- In the separate mixed-snapshot regression, 11 living infected (one 65 m away) plus 54 ordinary candidates draw 11 infected and 39 civilians. The IDs and total both stop at 50. This checks client selection with synthetic inputs. It does not establish that this exact mix currently spawns in Miami.

### Officers and the view behind the player

The second independent check adds an officer (ID 61440) and a separate camera turn with a full set of earlier casualties behind the player. The same isolated setup and animation time apply. The down flag here selects a reaction rig. A physics fall requires the game ragdoll system, which this test does not run.

| Quality and backend | Officer beside civilian 1024 | Earlier casualties behind the camera |
| --- | --- | --- |
| Low WebGPU | [before](occupied/webgpu-low-patrol.png) → [hit](occupied/webgpu-low-patrolHit.png) → [recovered](occupied/webgpu-low-patrolAgain.png) | [before](occupied/webgpu-low-behind.png) → [hit](occupied/webgpu-low-behindHit.png) |
| Medium WebGPU | [before](occupied/webgpu-medium-patrol.png) → [hit](occupied/webgpu-medium-patrolHit.png) → [recovered](occupied/webgpu-medium-patrolAgain.png) | [before](occupied/webgpu-medium-behind.png) → [hit](occupied/webgpu-medium-behindHit.png) |
| Low WebGL2 | [before](occupied/webgl-low-patrol.png) → [hit](occupied/webgl-low-patrolHit.png) → [recovered](occupied/webgl-low-patrolAgain.png) | [before](occupied/webgl-low-behind.png) → [hit](occupied/webgl-low-behindHit.png) |
| Medium WebGL2 | [before](occupied/webgl-medium-patrol.png) → [hit](occupied/webgl-medium-patrolHit.png) → [recovered](occupied/webgl-medium-patrolAgain.png) | [before](occupied/webgl-medium-behind.png) → [hit](occupied/webgl-medium-behindHit.png) |

All patrol views kept the officer and civilian visible. On hit the officer retained a rig, the civilian gained a rig and one healthy bystander moved to the batch. Counts stayed at 7 on Low and 13 on Medium. With 6 or 12 earlier casualties behind the camera, the visible civilian retained a rig and effect anchor. The separate camera-turn unit test first gives those earlier casualties all the rigs, then turns away and repeats the hit.
