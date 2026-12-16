# Codex handoff: Kaseya Center, Arsht Center and the Flagler Street core

Written 2026-12-16 against `main` at `2363476`. Tickets **#1474** (Kaseya Center, parody name), **#1478** (Adrienne Arsht Center), **#1477** (Flagler Street historic core: old Courthouse, Olympia Theater, duPont Building); data gap #1346. Their "blocked on research data" labels are stale: the research landed in `assets/miami/civic.json`. **Codex owns all three.** Visible work, so **the owner merges** after looking at your screenshots.

Read first, and nothing else: `CLAUDE.md`, `docs/miami/ARCHITECTURE.md` (binding contract), this file.

## 1. Owner's rules

- **FAMOUS FIRST.** Finish these landmarks before anything generic around them. No facade sweeps of ordinary Downtown blocks (#1405-#1407 fabric tickets wait).
- **LANDMARK BAR.** The owner found earlier landmark builds too plain. Photo-match the *signature details* (Kaseya's PV skylight canopy, Arsht's bridge and Sears tower, Olympia's blade and marquee), greenery and plaza dressing included. Do not drop features as "known gaps". **Night lighting is required, never optional.**
- **CLOSE ENOUGH.** Free downloadable assets that are very similar are fine (CC0 first, then CC BY; no Megascans, Fab or stylised low-poly packs). Bespoke modelling only where the shape makes the place recognisable. Reuse existing Miami palms, lamps, benches and railings, scaled or tinted.
- **Photo first.** Never build blind. Authority: OSM footprint + LiDAR roof > photos > ticket text. Log every estimate in your own dated section of `docs/miami/approximations.md`.
- **Parody names:** use `gameName` from `civic.json`. The arena is **"Kasaya Center"** (a test pins it); no sponsor logos (Kaseya, FTX, American Airlines). Arsht, Olympia, duPont and the Courthouse keep their real names.
- **Budgets never rise.** Low < 800k triangles and < 270 draws at every perf position; Miami entry share ≤ 70,000 bytes (`entry-chunk.test.ts`); `__game.lightKeyChanges` stays 0; no new server tick cost; everything loaded is freed in `dispose()`. Never loosen or skip a test; every bug fix ships a regression test.

## 2. The places, their data and state

All are kit type 0 (landmark) today, drawn as plain grey extruded massing. Coordinates below and in `civic.json` are packet-local; use `miamiToWorld` / `mi()` from `shared/world/miami/frame.ts` in client code. Heights are metres above ground unless marked NAVD88.

| Order | Place | `?at=` | Buildings (`civic.json` → `footprints`) | Signatures (`landmarks.features`, `siteFeatures`) |
| --- | --- | --- | --- | --- |
| 1 | **Kasaya Center** (601 Biscayne) | `bay-arena` | bowl `dt-w25312625` roof 38.36 (ground 6.43 NAVD88); NE wing `dt-w128452685` 19.81; SE waterfront wing `dt-w128452681` 13.12; East Plaza solar canopy `dt-w741593660` 14.56 | Wide pale curving bowl, overhanging west entry, raised entry promenade and South Plaza (~+5.5 m, 116 m), broad **Gate 7 stair** (28 m, 5.5 m climb), east canopy pierced by **14 circular PV skylights** (60.7 m). Colours `#D9DCDD #687F91 #B44942`. |
| 2 | **Adrienne Arsht Center** (1300 Biscayne) | `arsht-center` | Ziff Ballet Opera House `dt-w314061996` 44.73 (top 45.25); Knight Concert Hall `dt-w316752905` 37.88 (top 42.23); Knight high roof `pt-w468023522` 39.61 | Paired pale limestone volumes with tall glass lobbies; **Carnival Arts Bridge** over Biscayne (43.4 m, ~6.1 m soffit, walking surface ~7.76 NAVD88); stepped 1929 **Sears Art Deco tower** (~22.2 m) on the Ziff side; Thomson Plaza. Colours `#DED2AC #748E97 #B69259`. |
| 3 | **Olympia Theater** (174 E Flagler) | `olympia-theater-and-office-build` | office front `dt-w467892172` 41.77; rear auditorium `dt-w467892175` 23.07 | Green and gold vertical **OLYMPIA blade** (~6 m) over a projecting **illuminated marquee** (~8 m wide) and a freestanding **ticket booth**; narrow ornamental tower above. Colours `#CDC0A6 #356950 #CFA556`. Darlene Sound Room (200 E Flagler) is next door. |
| 4 | **Historic Courthouse** (73 W Flagler) | `courthouse` | `dt-w294683600` roof P90 89.45, dense upper 96.67 | Broad masonry base, ribbed central shaft, setbacks, **stepped pyramid crown to 102.4** (apex ±0.5; `heightNotes` resolves LiDAR vs published 336 ft), shoulder 79.6-81.1, parapet ledge 87.3-87.6. Colours `#D3CBBB #A49C8E #63666A`. |
| 5 | **Alfred I. duPont Building** (169 E Flagler) | `alfred-i-dupont-building` | `dt-w467891295` 75.52 | Tall pale Moderne/Deco corner shaft, stone pilasters, dark base, decorated bronze bank-entry panels. Colours `#D9CCB4 #666862 #3A3939`. |

`civic.json` also has `facades` rows (floors, floor-to-floor, ground-floor use, glass tint) and `meta` view counts per landmark. Read the rows for your place only (`python3 -c` or `jq` with the landmark key), never the whole file.

## 3. Photos (by URL; never commit them)

`civic.json` → `photos` rows per landmark key list licensed photos with URLs and credits, e.g. Phillip Pessar "Kaseya Center Downtown Miami FL, 5 April 2024.jpg" (CC BY 2.0, current branding), Edgar Serrano "AAArena Night.jpg" (night, CC BY 3.0), Ebyabe "Miami FL Arsht Center01.jpg", Robin Hill "Knight Concert Hall" (CC BY-SA 2.0), Ebyabe "Miami FL Downtown HD Olympia Theater tall pano01.jpg", Pessar "Olympia Theater Ticket Booth…", Daniel Christensen "Southwest side of the Dade County Courthouse in March 2011.jpg", Pessar "Alfred I. DuPont Building Downtown Miami 1937-1939", plus NOAA 2023 ortho tile crops. Rows flagged `old-branding` show the arena as American Airlines Arena: shape only. Fetch Commons images with `https://commons.wikimedia.org/wiki/Special:FilePath/<File name>?width=1280`; on 429 use `https://upload.wikimedia.org/wikipedia/commons/thumb/<md5[0]>/<md5[0:2]>/<name>/1280px-<name>` with ~8 s gaps.

## 4. Method

- **Opaque stone and render:** copy Freedom Tower's method. `packages/client/src/miami/freedom-tower.ts` draws the whole building into its tile's MASSING arrays through one hook in `miami-blockout-view.ts` `massing()` (`if (id === FREEDOM_TOWER_ID)`): zero extra draws, freed and cut with the tile, the collider stays the blockout prisms. Good for the Courthouse, duPont and the Olympia's office front.
- **Glass, signs, marquees, skylights and night light** need materials the massing doesn't have (it has **no emissive**). Use a small view of your own like `bayside-market-view.ts` / `bayfront-park-view.ts` (you built those), freed in `dispose()`, with Low/Medium draw counts measured.
- **Walkable plazas and the bridge** (Kaseya's South Plaza and Gate 7 stair, the Carnival Arts Bridge): colliders must match the drawing; steps ≤ 0.3 m for auto-step. If a site needs bespoke collider prisms instead of the OSM extrusion, follow the PAMM pattern on PR #1976: a shared data module → a `tools/miami` generator writing `assets/miami/<place>.json` → an override in `tools/miami/py/blockout.py` that cuts the OSM prisms and appends the bespoke ones last → the client skips those when drawing. Make your own override function and JSON; don't edit `museum_override`.
- Geometry helpers: `packages/client/src/miami/massing-builder.ts` (`Builder`, `lathe`). Import, don't modify.
- The Kaseya bowl's LED ring and any changing facade show are **out**: ARCHITECTURE.md allows no animated or colour-wash lighting. Static emissive only.

## 5. Night lighting (required)

Night is **emissive only**, no added lights (`lightKeyChanges` = 0). `&time=22` shots must show, matched to night photos where `civic.json` has them: Kasaya's glazed concourse and canopy skylights lit, Arsht's tall glass lobbies glowing warm with the bridge's underside lit, the Olympia marquee bulbs and the blade's neon lettering, the Courthouse crown floodlit (emissive gradient), duPont's lit bank-hall windows. Where there is no night photo, say so in `approximations.md`.

## 6. Order of work (one PR per place)

Branches: `kasaya-center`, `arsht-center`, `olympia-theater`, `flagler-courthouse`, `dupont-building` (the last two can share a PR if small). Branch each from `main`. At most two place agents at once; one fresh subagent per place.

## 7. File boundaries

**Codex owns:** new files for these places (`kasaya*.ts`, `arsht*.ts`, `olympia*.ts`, `courthouse*.ts`, `dupont*.ts`) in `packages/client/src/miami/`, `packages/shared/src/world/miami/`, `tools/miami/src/`; their `assets/miami/<place>.json`; your own override functions in `blockout.py`.

**Claude keeps (don't edit):** Museum Park/PAMM (`pamm.ts`, `museum-park.ts`, `museum_override`, PR #1976); `freedom-tower.ts`; the Brickell/Downtown tower kit (`tower-*`, `podium-*`, `shaft-*`, `towers/*.json`, `tower-table.json`, `kit*.json`, `kit-classify.ts`, `miami-brickell-downtown.ts`); `massing-builder.ts`; ground/DEM, crossings, residency/streaming, marinas. Bayfront Park and Bayside stay as they are; Kasaya's south edge borders Bayside, so don't move its data.

**Shared, additive only:** `miami-blockout-view.ts` (one hook line per landmark), `places.ts`, `CREDITS.md` (+ `pnpm assets:credits`), `approximations.md`, `registry.ts`, `tables.ts`, `data-hash.ts` (regenerate only), `furniture.ts`, `street-lights.ts`, `street-trees.ts`, `street-furniture.ts`. Expect to merge `main` before each push; `data-hash.ts` conflicts are fixed by taking either side and re-running `pnpm miami:hash`.

## 8. Regen order after any data change

Your generator (if any) → `python3 blockout.py --check` and `python3 grid.py --check` (in `tools/miami/py`, `pip install -r requirements.txt`) → `pnpm miami:lamps` / `pnpm miami:trees` / `pnpm miami:furniture` if you changed those → `pnpm --filter @game/miami place-list` if sites changed → **`pnpm miami:hash` last** → `pnpm assets`. Never hand-edit generated files. Restart the dev server after the hash changes or clients reload forever.

## 9. Done looks like (per PR)

- Reads as the real place from its `?at=` link, realistic, not cartoon. Roof heights within ±0.5 m of LiDAR (Courthouse crown to the 102.4 apex), footprints within 0.5 m. No invisible walls, no walking into hollow shells.
- **Real-game screenshots from a headless browser** (`tools/miami/podium-shots.mjs --camera x,y,z,tx,ty,tz --name N --out DIR` works for any Miami spot): Low and Medium, day and `&time=22`, one phone viewport, plus a side-by-side with a credited reference photo, in the PR body as attachments, or as small JPEGs under `docs/miami/review/<ticket>/` (the owner can't easily open branches). Link `https://goytheftauto.live/?at=<place>`.
- Triangle and draw counts at the perf positions in the PR body; Vitest for geometry rules (counts, caps, collider = drawing).
- `npx vitest run <file>` for single files; one `gh run watch <id> --exit-status` per CI wait; push WIP every ~30 minutes and comment on the ticket at each milestone; start a fresh session at ~150k tokens rather than compacting.
