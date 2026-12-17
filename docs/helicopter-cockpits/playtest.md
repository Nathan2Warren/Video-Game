# Helicopter cockpits

[Issue #2079](https://github.com/BigOleHealz/Video-Game/issues/2079) covers the Apache pilot and both Black Hawk front seats. The Black Hawk exterior and its built-in crew remain separate work under [#2078](https://github.com/BigOleHealz/Video-Game/issues/2078).

## Try it

Turn on **Settings → Always first person** and board either helicopter at the military base with **E**. In the Black Hawk, **1** selects the pilot on the right and **4** selects the co-pilot on the left. **2** and **3** use the door guns. **5–8** select cabin seats.

Hold **Alt / Option** and move the mouse to look around without steering. Release to return. Hold **B** to glance at the controls. With reduced motion, move the mouse while holding the key to choose the angle. Toggle **Always first person** off to return to the chase camera.

Both aircraft have stylized panels and moving controls. The cyclic follows the disc tilt and the collective follows the climb rate. The switches are decorative.

- The **Black Hawk** has two wide windscreens and cyan dials. The head-up display follows your front seat and shows heading, speed in knots and height above ground in feet.
- The **Apache** pilot looks over the lower front station through a flat windscreen. The left display shows attitude, heading, speed, height and climb rate. The right display shows a north-up map with the helicopter's position and heading. A round backup attitude indicator sits beneath the rotor readout. The centre of the windscreen stays clear for the existing gunsight.
- Low quality simplifies the frames and controls while keeping the same flight data and sightlines.

## Local flight checks

Captured in Chrome on WebGPU at 1440 × 810 on Medium, with a second client on Low at 1280 × 720 for the co-pilot flight. Test servers spawned players beside the helipads, disabled ambient traffic, pedestrians, dogs, police and marine traffic, and used the game clock controls for daylight, sunset and night. Players boarded, changed seats and flew using game inputs.

| View | UH-60 Black Hawk | AH-64 Apache |
| --- | --- | --- |
| Day | [Banking over the runway](hawk-bank.jpg) | [On the helipad](apache-day.jpg) |
| Sunset | [Climbing into the sun](hawk-gold.jpg) | [Banking toward the skyline](apache-dusk.jpg) |
| Night | [Climbing toward the city](hawk-night-air.jpg) | [Climbing toward the city](apache-night-air.jpg) |
| Controls | [Across the two stations](hawk-left.jpg) | [Looking down at the cyclic and collective](apache-panel.jpg) |

- Both pilots switched between first and third person on the pad and in flight. Both looked left and right without changing heading, climbed, flew forward, braked, banked, landed and exited. The panel stayed fixed in the cabin and the horizon tracked the bank. The Black Hawk projection matched the panel. In the Apache, the right display followed the helicopter and the central aiming point stayed above the front station.
- On the Black Hawk, a second player fired both door guns, moved through the cabin and took the co-pilot seat. The [co-pilot view in a night bank](hawk-copilot-bank.jpg) shows the pilot on the seat list. The co-pilot switched views in flight and stayed aboard through landing.
- The [two-client regression](../../e2e/black-hawk-seats.spec.ts) checks the two eye positions in the aircraft frame, independent camera switching and the handoff between the front seats and door guns.
