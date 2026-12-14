# packages/shared rules
Pure TS simulation: no DOM, no Three.js. Runs on the server; the client runs it only to predict.
- Deterministic: no `Math.random()` (seeded RNG) and no wall-clock time (use the tick). ESLint enforces it.
- No default exports. No module-level mutable state (constants and pure lookup tables are fine).
- Network messages are binary and versioned: change the schema in one place in `src/net`, with a round-trip test.
- No strings in the 15 Hz snapshot; names and text go in event messages.
- Wire ids are per room and per session. Anything persistent (cash, stats, unlocks, look) is keyed by account through one interface like `Wallet`.
- New places worth finding: add to `PLACES` in `src/world/places.ts` (the `?at=` link) and `mapPois` in `src/world/map.ts`, placed from its own constants so it follows the world.
- Destruction: server tracks chunk state (`fracture()` chunks) and broadcasts seeded events; debris is client-only.
