# packages/client rules
Three.js WebGPURenderer (WebGL2 fallback), audio, input, UI, prediction.
- Client predicts the local player and vehicle, replays unacknowledged inputs, blends errors; everything else renders ~100 ms in the past.
- Client systems belong to the world session and tear down with it (leaving a room returns to the home screen without reload). Streaming: each loaded object belongs to a cell whose `dispose()` frees geometry, textures, materials, audio, listeners. Dropped clones call `releaseClone()`.
- On-screen prompts never name a key: use `src/input-hints.ts` (`pressHint`, `holdHint`, `control`, `keyTag`). Every prompted action needs a phone button. New keys go in `src/controls-data.ts`.
- Quality tiers come from one settings object; don't branch on device type elsewhere.
- Buildings: `src/kit/` plans footprints into kit pieces (seeded by building id), merges per material, cuts destructible ones along shared `fracture()` chunks.
- Map UI is `src/map-ui.ts`, drawn from the layout.
- Traps: max 8 vertex buffers per mesh (WebGPU); never add lights at runtime (fixed light pool, `__game.lightKeyChanges` must stay 0); bakes go inside `withSyncPipelines`; frame-reading meshes need `screenOnly()`; defer big node builds; no heavy content at origin on frame 1. Detail: memory note ci-perf-traps / `docs/PLAN.md` budgets.
- Headless tests: no pointer lock, drive input with `__game.press('Mouse0')`.
