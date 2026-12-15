# Harbor Key weather checks

This is the client presentation checkpoint for milestone 1 of [The Fall of Harbor Key](https://github.com/BigOleHealz/Video-Game/pull/1849). The server owns the stage tick, run ID and sampled start intensity. Rendering and sound sample that curve locally. Changing quality, mute or reduced flash sends no weather messages.

## Gradual dusk during wave 4

These Chrome captures show the same Harbor Key street on Low at 960 × 540. The test advanced an isolated room’s clock to sample the start, middle and end of the 90-second transition. The two scheduled blocks had lost power by the first capture. Daylight, wind, fog and rain continued changing throughout the wave.

| 9 s · 0.5% rain | 46 s · 10% rain | 91 s · 20% rain |
| --- | --- | --- |
| ![First drops in daylight](../screenshots/harbor-key/low-rain-09s.jpg) | ![Light rain at sunset](../screenshots/harbor-key/low-rain-46s.jpg) | ![Light rain under streetlamps](../screenshots/harbor-key/low-rain-91s.jpg) |

## Same street, six stages

Chromium WebGPU at 960 × 540, facing down the same street from (−2, 2.15, −185). Both clients shared an isolated room. Fights were accelerated on the server. The stage transitions and weather ramps ran on room time. The Medium client used touch emulation, muted FX and reduced flash.

| Stage | Low | Medium |
| --- | --- | --- |
| Outbreak | ![Low outbreak](../screenshots/harbor-key/low-outbreak.jpg) | ![Medium outbreak](../screenshots/harbor-key/medium-outbreak.jpg) |
| Evacuation | ![Low evacuation](../screenshots/harbor-key/low-evacuation.jpg) | ![Medium evacuation](../screenshots/harbor-key/medium-evacuation.jpg) |
| Rolling blackouts | ![Low rolling-blackouts](../screenshots/harbor-key/low-rolling-blackouts.jpg) | ![Medium rolling-blackouts](../screenshots/harbor-key/medium-rolling-blackouts.jpg) |
| Grid failure | ![Low grid-failure](../screenshots/harbor-key/low-grid-failure.jpg) | ![Medium grid-failure](../screenshots/harbor-key/medium-grid-failure.jpg) |
| Storm | ![Low storm](../screenshots/harbor-key/low-storm.jpg) | ![Medium storm](../screenshots/harbor-key/medium-storm.jpg) |
| Isolation | ![Low isolation](../screenshots/harbor-key/low-isolation.jpg) | ![Medium isolation](../screenshots/harbor-key/medium-isolation.jpg) |

## Playback and cover

- Each browser started the six dispatch clips exactly once, including the muted client. Both clients showed the captions. A separate mid-line reconnect restored the current stage without a broadcast.
- Both clients hit 0%, 0%, 20%, 60%, 100% and 12% rain. The reduced-flash client drew no bolts. Both scheduled three thunder cues during the test. The wiped run returned to dry conditions with all four groups powered.
- At full rain the camera submerged and drew zero streaks. The underwater fog density took over at 0.0393. Rain resumed at the live intensity when the camera surfaced.
- The market probe at (15, −198) hit the intact roof at 6.30 m. There were no streak centers in the interior sample below 6.15 m. After breaking the local roof chunks the same probe hit 0.09 m and the sample contained 39 streaks. Cache invalidation on rebuilding is also unit tested.
- The shoulder light came on with the warning. Entering a parked car disabled the shoulder pool, enabled sheltered sound and left the headlights on after all four groups shut down.

![Stopped car at blackout](../screenshots/harbor-key/blackout-car.jpg)

## Low frame cost

A separate local Chromium WebGPU run held the same street view, input and stage. A temporary Playwright probe toggled the client weather values in four consecutive 6.1-second windows, discarding the first nine frames in each and excluding bolt frames. The probe used requestAnimationFrame intervals and the renderer’s draw counter. No benchmark switch ships.

| Weather | Frames | Median ms | p95 ms | Median draws |
| --- | ---: | ---: | ---: | ---: |
| On | 345 | 16.7 | 17.9 | 163 |
| Off | 358 | 16.6 | 18.0 | 162 |
| Off | 357 | 16.7 | 17.7 | 162 |
| On | 336 | 16.7 | 17.7 | 163 |

Rain used one additional draw and its update measured 0.1 ms at p95. The depth-tested fork and glow share one further mesh during a strike. These measurements cover a desktop street scene at full rain. Physical phone testing, simultaneous peak crowds and a long soak remain open. Chromium also logged WebGPU validation errors for some city and underwater materials during local checks.
