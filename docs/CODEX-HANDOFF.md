# Codex handoff: Miami wave W2 (foundations, second wave)

Written 2026-12-12 against `main` at `9fbc0ae`; ticket states checked on GitHub that day. This covers **one phase only**: finishing wave W2 of the real-Miami roadmap. Wave W3 (content: MI6 landmarks, the MI7 kit, MI8 towers, MI12 road graph) starts after it and is out of scope.

Read before starting: `CLAUDE.md` (repo rules, commands), `docs/miami/ARCHITECTURE.md` (**binding** Miami contract), `docs/miami/ROADMAP.md` §4 W2 and its appendix table, and each ticket's body. A ticket body's dated **Addendum** sections win over its older text, and `ARCHITECTURE.md` wins over both.

## 1. The phase

W2 makes Miami's foundations ready for content: hero buildings that scale, the lazy chunk split, getting players into and around Miami (lobby start, respawn, ferries), and the bridge approaches. Several W2 tickets are already built and in PRs; the rest are yours.

### Already done or in a PR: don't redo, don't touch the branch

| Ticket | State |
| --- | --- |
| #1571 F3 ground + `baseY`, #1572 F4 per-tile residency | Merged, closed |
| #1551 N1 data tables through `pnpm assets` | PR #1664 merged; issue still open (close it once you've confirmed its criteria) |
| #1574 F6 polygon destruction | PR #1674, waiting for the owner |
| #1575 F7 decks for bridged streets | PR #1667, waiting for the owner |
| #1338 DEM ground (offline half) | PR #1661 open; the in-game half follows it |
| #1510 Miami Beach Marina | PRs #1680 and #1686, waiting for the owner |
| #1511 Bayside, Miamarina, Miami River boats | PR #1684, waiting for the owner |

### Yours, in this order

| # | Ticket | Notes |
| --- | --- | --- |
| 1 | **#1339** causeway approaches + bridge deck profiles (data) | Was waiting on Codex drop 5c; 5c and 7c are pushed (`codex/miami-specs-5c`, `-7c`, each with `REPORT.md`). Venetian clearances/soffits are already ingested (`assets/miami/water/bridges.json`, PR #1650). Still to take: I-395 clearance (MI4 used an estimated 7.5 m), soffits on all 22 bridge rows, the South Miami Ave 21 ft vs 19 ft conflict. The Star Island link has no span record: build it from OSM way `w34440368` plus its 8 deck samples. Unblocks #1232. |
| 2 | **#1361** lazy chunk split + texture budget inside Miami | Blockers closed. The eager Miami source is ~69,957 of the 70,000-byte `entry-chunk.test.ts` cap; this ticket is what makes room. Never raise the cap. |
| 3 | **#1311** lobby "Start in Miami" → **#1312** respawn in Miami → **#1553** Night lobby choice (rooms held at 22:00) | Blockers closed (#1572, #1578). Putting a player in Miami must wait for resident colliders and check the data hash in the Hello. |
| 4 | **#1508** ferry docks → **#1313** ferries both ways → **#1509** ferry fast travel | #1509 needs a phone button for every action. |
| 5 | **#1513** map tiles for the islands, causeways and backdrop | The map and minimap are client-only (`client/src/map-ui.ts`). |
| 6 | **#1232** Venetian, Rickenbacker and Port Bridge approaches and decks | After #1339. Builds on #1667's deck work: wait for the owner to merge #1667, or stack on its branch. |
| 7 | **#1217** ingest Codex terrain, seawalls, bridge approaches, street furniture | Partly covered by #1660/#1661; diff what's left against the ticket. |
| 8 | **#1573** F5 hero buildings per tile + colliders that match the drawing | Builds on MI5's branch `miami-deco-heroes` (PR #1561, waiting for owner review 2, #1239). Stack it on #1561 so they merge together; the owner must approve #1561 first. |

Run at most three at once, and never two that write the same output file (`assets/miami/*`, `data-hash.ts` and `buildings.json` conflict constantly). One ticket per branch and PR.

## 2. Miami rules you need

- **Frame:** Miami sits north of the original map. `MIAMI_ORIGIN = (4500, -8188)`; `world = packet-local + MIAMI_ORIGIN`. Packet-local is UTM 17N minus (587042.398, 2851015.762), x east, z south, Ocean Drive & 5th St at (0, 0). Anything written before 2026-12-11 quotes the old frame: **new z = old z − 12288**.
- No Miami world literal in code or tests: use `placed()`, `miamiToWorld`/`miamiToLocal` (`shared/world/miami/frame.ts`). Committed data is packet-local and labelled `"frame": "packet-local"`. Nothing north of world z −16384.
- 64 m cells, 256 m tiles; districts are tile sets. Colliders load only through per-tile residency (`residency.ts`). Building bases sit on `baseY`, never `groundNavd88` (they'd float ~1.9 m).
- Data reaches the game through the ingest scripts (`tools/miami/py/codex_*.py` → `assets/miami/`) and binary tables (`tools/assets/src/miami/registry.ts`). Game code never reads raw Codex CSVs. The newest drop or `-vN` file wins.
- After any data change: `python3 grid.py --check`, `python3 blockout.py --check` (in `tools/miami/py`), then `pnpm miami:hash`. When merging main into a data branch, take the data whole from the side with the newest data, then re-run those.
- Open data only (OSM, Overture, NOAA, USACE, FHWA NBI). **No Google data, no Miami-Dade County GIS layers.** Every estimate goes in `docs/miami/approximations.md`.
- Everything the server allocates for Miami is created and disposed by the room's `MiamiZone`; client pieces live in the lazy Miami chunk and are freed by `dispose()`.

## 3. Rules from the owner

- Descriptive branch names (`miami-lobby-start`, not generated ids). `main` requires `CI passed`.
- **Merging:** behind-the-scenes Miami work (data, no visible change) merges on green. **Anything the player sees waits for the owner's word.** Doc-only PRs put `[skip render]` in the squash title (merges deploy and cost build minutes).
- **Done means screenshots from the real game** (Low and Medium, day and `&time=22`, headless/cloud browser) in the PR, plus a direct link like `https://goytheftauto.live/?at=miami` (add a `PLACES` entry if needed). Unit tests alone don't count. Fix ugliness you notice.
- **Never raise a perf budget:** Low < 800k triangles and < 270 draws at every perf position, Medium first download 15 MB, server tick within the 2 ms gate, start-up memory unchanged. Lazy-load or cut instead.
- **Phone:** every action has a touch button; prompts go through `client/src/input-hints.ts`; new controls go in `client/src/controls-data.ts`.
- **Assets:** open-source first (CC0, then CC BY; record in `CREDITS.md`, run `pnpm assets:credits`). Reuse before you build: variants (boats, ferries, lamps, palms) are scaled or tinted copies of existing models.
- Every bug fix ships a regression test. Never skip or loosen a test to go green. Label a PR `full-ci` only for netcode, e2e/perf specs, perf budgets, the tick hot path or CI (#1311, #1312 and #1509 likely qualify), once it's otherwise done.
- Push WIP about every 30 minutes and post a handoff comment on the ticket at each milestone.
- Don't touch the airport island (x 160..750, z 240..445 in the original map).

## 4. Traps

- WebGPU allows max 8 vertex buffers per mesh (otherwise invisible; WebGL and headless screenshots hide it).
- `__game.lightKeyChanges` must stay 0: no new real lights (use emissive).
- One-off bakes go inside `withSyncPipelines`; dropped clones call `releaseClone()`; defer heavy node builds.
- Up-facing surfaces in shade render blue: bake a warm tint into vertex colours.
- Don't run Vitest in a worktree with symlinked `node_modules` (Miami tests fail falsely). Don't edit client source or run tests while a dev server is up for screenshots.
- CI e2e runs without `dist-assets`; move local `dist-assets` aside before calling an e2e failure a regression.

## 5. Commands

```
pnpm install && pnpm assets    # assets ~2.5 min cold
pnpm dev                       # server :8787, client :5173; try ?at=miami
pnpm typecheck && pnpm lint && pnpm test
pnpm test -- <file>
pnpm e2e --trace off
```

## 6. Report back

Per ticket: what was built, what was checked (tests, screenshot paths, draw and triangle numbers, `perf:server` if the server changed), what was approximated, and the `?at=` link.
