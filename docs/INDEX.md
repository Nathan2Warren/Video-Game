# Docs map

Moved out of CLAUDE.md. Open only the doc for your area.

- **Design and features:** `docs/HANDOFF.md`
- **Stack, architecture, milestones, budgets and risks:** `docs/PLAN.md`
- **Zombie Survival** — [current waves](ZOMBIE-WAVES.md), [records](ZOMBIE-LEADERBOARD.md) and [proposed gameplay and city collapse](zombie-survival/city-collapse.md)
- **Online game (rooms, accounts, friends, player feature requests):** `docs/ONLINE.md`
- [**Gun Game**](GUN-GAME.md) covers the nine-stage free-for-all at Lantern Point, its controls and its round rules.
- **Player feature requests (paid and free, triage, Stripe, sandboxed builds; Part 2: public board, upvotes, pledges, automatic builds):** `docs/FEATURE-REQUESTS.md`
- **Destructible buildings (built: low-rise walk-ins, collapses, rebuild, towers' upper floors, mansions):** `docs/DESTRUCTION.md`
- **Fish species (tuna, marlin, reef fish: the species table, schools, models and how to add one; the data a boat fishing game will reuse):** `docs/FISH.md`
- **Gun audio (reloads, casings, surface impacts, indoor reverb, hooks for new weapons):** `docs/GUN-AUDIO.md`
- **Invite code and the /preview lobby (`GAME_ACCESS_CODE`, running locally):** `docs/ACCESS.md`
- **Real Miami at 1:1 (separate area north of the map: location, data and rights, phases MI0 to MI14; the north extension and the cut segments toward Fort Lauderdale are in `docs/miami/NORTH.md`):** `docs/MIAMI-ISLAND.md`; its binding architecture contract (directories, coordinates, grid, data schemas, zone/residency, road graph, fix-first tasks) is `docs/miami/ARCHITECTURE.md`; the build order (waves, owner gates, Codex waits) is `docs/miami/ROADMAP.md`
- **Seabed life (crabs, lobsters, turtles, urchins; species data, placement, client view, models):** `docs/SEABED-LIFE.md`
- **Controls screen:** `client/src/controls-data.ts` lists every key (by `KeyboardEvent.code`) and phone button; `controls.test.ts` fails if a listed key isn't handled in the client or a phone label isn't a real button. Add a new control there. Opens from the "? Controls" button, the top row of the ☰ menu, F1, the ⋯ panel on a phone and the lobby.
- **Old game (reference implementation):** https://github.com/BigOleHealz/crowd-sourced-game. Read it for exact gameplay and sync behaviour. Don't copy its rendering. Its Claude-made systems are copied to `reference/claude-systems/`, and the map sketch is in `reference/map/`.

## Status

M0 done; M1 one-block slice next (`docs/PLAN.md`). Online track in `docs/ONLINE.md`.
