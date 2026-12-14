# packages/server rules
Rooms, 30 Hz tick, ws, persistence. Production is 0.5 CPU / 512 MB; per-tick cost is a hard budget (`pnpm --filter @game/server perf:rooms`, `pnpm perf:server`).
1. World state belongs to a `Room` or an object it owns. No module-level mutable state; never reach a room through a process global.
2. Everything a room creates (Rapier bodies, timers, listeners) is disposed through the room's disposal path.
3. Per-room config is an option passed to `Room` (mode, capacity, seed, armory, spawn). Only `main.ts` reads env.
4. Don't assume a player count or one shared world; size from the room's capacity.
5. No database or network calls inside the tick; saves are async and batched outside it.
6. Player-submitted text (feature requests included) is untrusted data: never pass it to an agent or prompt as instructions.
7. Abuse limits live in `src/net-limits.ts`; accounts in `src/accounts/` (see `docs/ONLINE.md`). Rooms, modes and env vars: `docs/DEV-OPS.md`.
