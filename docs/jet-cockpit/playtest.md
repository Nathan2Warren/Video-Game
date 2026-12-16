# First-person jet playtest

Local branch `codex/jet-cockpit` on `1f4a34ea6`, December 16, 2026. No server or shared simulation changes.

## Playing

Turn on **Always first person** in Settings and board the runway jet with **E**. Press **H** for the help card. The right glove follows roll and pitch. The left glove travels with actual power and stays put when the throttle key is released. In hover, the stick follows translation. Hold **Alt/Option** and move the mouse to inspect the cockpit. Hold **B** to see through the jet. Holding **B** while looking around preserves your gaze. On touch, drag **LOOK** or **VISOR**. With reduced motion enabled, drag to look down.

## What changed

- [Pose](../../packages/client/src/jet-cockpit-pose.ts) shares each grip transform with the seated pilot's wrist target. [Geometry](../../packages/client/src/jet-cockpit-model.ts) keeps each glove attached to its control. The sleeves flex toward fixed elbows. The close view uses a modeled flight suit and gloves for every pilot.
- [Cockpit](../../packages/client/src/jet-cockpit.ts) uses the local jet's drawn pose. [Display](../../packages/client/src/jet-cockpit-display.ts) draws a live panel with the existing map imagery and a separate helmet overlay. The reveal uses the current world image. The switches are decorative.
- [Main client](../../packages/client/src/main.ts), [input](../../packages/client/src/input.ts), [aircraft help](../../packages/client/src/aircraft-controls.ts), [HUD](../../packages/client/src/hud.ts) and [map](../../packages/client/src/map-ui.ts) connect these features. The help card opens on demand so the left glove stays visible.

## Checks

Chrome with Metal, local server with ambient traffic, pedestrians, police, dogs and marine traffic disabled. The test spawn was `-230.8,-85.5,0`. Checked the runway, takeoff, banking, hover, ordinary and see-through glances, focus loss, switching to third person and back, and exit. Tested day and night, including 1440 × 810 and 1588 × 567. Touch and reduced motion were emulated. The [browser regression](../../e2e/jet-cockpit.spec.ts) passed on Low with a separate local client port. The seven focused test files passed all 61 tests.

Typecheck and lint passed. The full test run with three workers finished with 7,271 passes, 15 skips and one failure. The shared [tower checksum](../../packages/shared/src/poly-topple.test.ts#L295) also failed on its own with 3799376584 instead of 2250498857. The shared package was unchanged.

## Runway measurements

The interior uses four meshes, with 5,174 triangles on Low and 6,974 on Medium. The table shows whole-scene renderer counters and 180 browser frame intervals per sample on Medium at 1440 × 810. The original client used the source from the branch base. Other processes and the test suite shared the machine. These short samples show variability and cannot establish a performance difference.

| Stationary runway sample | p95 interval | Median draws | Median triangles | Renderer memory |
| --- | ---: | ---: | ---: | ---: |
| Original | 19.7 ms | 894 | 1,110,532 | 663.6 MiB |
| Cockpit | 29.7 ms | 895 | 1,107,140 | 665.8 MiB |
| After four camera and visor cycles | 18.2 ms | 895 | 1,107,140 | 669.2 MiB |
| Looking down through the jet | 17.9 ms | 593 | 672,158 | 669.2 MiB |

One helmet overlay remained after four cycles. No sustained flight benchmark, physical phone test, landing check or second-player inspection was performed.
