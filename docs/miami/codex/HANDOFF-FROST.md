# Codex handoff: Frost Science and Maurice A. Ferré Park (Museum Park)

Written 2026-12-16 against `main` at `2363476`. Ticket **#1475** (MI10: Pérez Art Museum, Frost Science and Museum Park). Its "blocked on research data" label is stale: the research landed in `assets/miami/civic.json`. Claude keeps the **Pérez Art Museum (PAMM)** half of #1475; **Codex owns Frost Science and the park lawn.** Visible work, so **the owner merges** after looking at your screenshots.

Read first, and nothing else: `CLAUDE.md`, `docs/miami/ARCHITECTURE.md` (binding contract), this file. Everything you need from earlier handoffs is repeated here.

## 1. Owner's rules

- **FAMOUS FIRST.** Finish the famous place before anything generic around it. No sweeps of the ordinary Park West blocks.
- **LANDMARK BAR.** The owner found earlier landmark builds too plain. Photo-match the *signature details*, greenery included. Do not drop features as "known gaps". **Night lighting is required, never optional.**
- **CLOSE ENOUGH.** Free downloadable assets that are very similar are fine (CC0 first, then CC BY; no Megascans, Fab or stylised low-poly packs). Bespoke modelling only where the shape makes the place recognisable (the planetarium sphere, the aquarium cone). Reuse existing Miami palms, lamps, benches and railings, scaled or tinted.
- **Photo first.** Never build blind. Authority: OSM footprint + LiDAR roof > photos > ticket text. Log every estimate in your own dated section of `docs/miami/approximations.md`.
- **Budgets never rise.** Low < 800k triangles and < 270 draws at every perf position; Miami entry share ≤ 70,000 bytes (`entry-chunk.test.ts`); `__game.lightKeyChanges` stays 0; no new server tick cost; everything loaded is freed in `dispose()`. Never loosen or skip a test; every bug fix ships a regression test.
- Parody names only where `civic.json` gives a `gameName` that differs from the real name (Frost and Ferré Park keep their real names).

## 2. What is there today

- **Frost and PAMM share ONE OSM building**, `dt-w1381279639` (a base prism plus parts). Before #1976 the whole campus was a single 20.7 m slab. On Claude's PAMM branch, Frost's parts stand on the ground but are still plain grey massing.
- Frost parts (`civic.json` → `footprints`, landmark `frost-science`): `pt-w1381279640` roof 31.07 m, `pt-w484587351` exhibition wing 28.02 m, `pt-w1381279642` lower part 26.62 m, `pt-w484587349` planetarium part 20.72 m, `dt-w1381279641` small roof 3.67 m. Outlines `w319426548` (campus, context only) and `w551736013` (ground 3.79 m NAVD88).
- Signatures (`civic.json` → `landmarks`, `siteFeatures`, `siteControls`): white **planetarium sphere** 20.42 m diameter (67 ft published), centre about (−5662.5, −1151.5); **Gulf Stream aquarium**: a cone-shaped tank (nominal span 30.48 m, top ring ~8.2 m) under a white tensile cover about 27 m, with a 9.45 m **oculus** lens; stacked outdoor viewing levels; ship-bow aquarium edge; south opening to the park. Colours `#E7E7E1 #68A9BC #26496B`.
- **Ferré Park** (`maurice-a-ferre-park`): outline `w319426549`; main lawn `ferre-main-lawn` about 164 × 91 m centred near (−5521, −1021); bay-facing lawns, palm rows, the baywalk, cross-park connections from Biscayne and the museum terraces. Colours `#5D7848 #C4BDAE`. Ground numbers near PAMM (NAVD88): park lawn 4.7, deck between the museums 6.1, baywalk 1.7, building base 2.04. Steps ≤ 0.3 m so the player auto-steps.
- Coordinates in `civic.json` and here are packet-local (the frame `museum-park.json` and `blockout.py` check with `frame.require_local`). Use `miamiToWorld` / `mi()` from `shared/world/miami/frame.ts` in client code.
- `?at=` links: `phillip-and-patricia-frost-museu` (Frost), `museum-park` (lawn), `perez-art-museum-miami` (PAMM, park side).

## 3. Photos (by URL; never commit them)

`civic.json` → `photos` rows for `frost-science` and `maurice-a-ferre-park` list licensed photos with URLs and credits: Dan Lundberg "20170829 Miami 1881 Frost Science Museum sRGB.jpg" (CC BY-SA 2.0), Phillip Pessar's Flickr Frost set (CC BY 2.0), Werner Bayer "Miami City-8" (CC0, the lawn), Beanjamin's causeway view, plus a NOAA 2023 ortho tile crop for each site. Fetch Commons images with `https://commons.wikimedia.org/wiki/Special:FilePath/<File name>?width=1280`; if that returns 429, use `https://upload.wikimedia.org/wikipedia/commons/thumb/<md5[0]>/<md5[0:2]>/<name>/1280px-<name>` with ~8 s gaps. The Knight Foundation "rendering" row is not a photo; don't match to it.

## 4. Branching and the PAMM dependency (read before you start)

Claude's **PR #1976** (`museum-park-pamm`) rebuilds PAMM and introduces the files you'll extend. It is open, waiting for the owner.

- **Until #1976 merges, branch off `museum-park-pamm`** (stacked) and mark your PR as stacked on #1976 in its body. After it merges, merge `main` into your branch.
- How PAMM works (single source of truth): `packages/shared/src/world/miami/museum-park.ts` holds the frame and `pammPrisms()`. `pnpm --filter @game/miami museum-park` (`tools/miami/src/museum-park.ts`) writes `assets/miami/museum-park.json`. `tools/miami/py/blockout.py` `museum_override` cuts the building's OSM prisms with the PAMM canopy outline, lowers the deck part `w484587328`, stands Frost's parts on the ground and **appends the bespoke PAMM prisms LAST**. The client (`miami-blockout-view.ts`) skips the last `PAMM_PRISM_COUNT` prisms of that building and `pamm.ts` draws the museum into the tile's massing arrays.
- **Your Frost prisms go in the same pipeline:** add a `frostPrisms()` export (new code below PAMM's, don't edit PAMM's), write them into `museum-park.json` **before** PAMM's prisms, and give the client a `FROST_PRISM_COUNT` skip alongside PAMM's (or generalise the skip to "bespoke prisms = PAMM + Frost"). Draw Frost from a new `packages/client/src/miami/frost.ts` with its own test, called next to `pamm(a, base)`.
- Freedom Tower's method is the model for opaque stone and render: `packages/client/src/miami/freedom-tower.ts` draws into the tile's MASSING arrays (zero extra draws, freed with the tile; collider stays the prisms). Its limit: the massing material has **no emissive**. For glass, water, the oculus and **night light** you need your own small material set, like `bayside-market-view.ts` / `bayfront-park-view.ts` (you built those), freed in `dispose()`.
- Shared geometry helpers: `packages/client/src/miami/massing-builder.ts` (`Builder`, `lathe`, good for the sphere and cone). Import, don't modify; if you need a new helper, add it in your own file.
- Traps from PAMM: slats as real thin strips shimmer badly (moiré), so use solid bands or textures; `data-hash.ts` conflicts on every merge: take either side and re-run `pnpm miami:hash`.

## 5. Night lighting (required)

ARCHITECTURE.md's rule: night is **emissive only**, no added lights, no animated or colour-wash programs. Day/night shots from `&time=22` must show: the planetarium sphere softly uplit (emissive gradient at its base), the aquarium oculus and cone glowing blue from below, lit gallery glazing on the wings, and path lights along the park walks and baywalk (reuse the Miami lamp model and `street-lights` data if they fit; otherwise emissive bollards). Match a night photo if one exists in `civic.json` photos; if not, say so in `approximations.md`.

## 6. Order of work (one PR each)

1. **Frost Science** (`museum-park-frost`): sphere, aquarium cone + tensile cover + oculus, wings with stacked viewing levels, ship-bow edge, south opening to the park; walkable outdoor levels where the photos show them, colliders matching the drawing; night light.
2. **Ferré Park lawn** (`museum-park-lawn`): grade the main lawn to LiDAR (smooth, no stair-stepping), palm rows from photos and the NOAA ortho, walks, baywalk railing, the Biscayne connections; night path lights. Low flora must hold the budget.

## 7. File boundaries

**Codex owns for this handoff:** new `frost*.ts` / `ferre-park*.ts` / `museum-park-lawn*.ts` files in `packages/client/src/miami/`, `packages/shared/src/world/miami/`, `tools/miami/src/`; Frost/lawn sections you add to `museum-park.ts`, `tools/miami/src/museum-park.ts` and `blockout.py` `museum_override` (append; don't rewrite PAMM's code).

**Claude keeps (don't edit):** `pamm.ts`, `pamm.test.ts`, the PAMM constants and functions in `museum-park.ts`; `freedom-tower.ts`; the Brickell/Downtown tower kit (`tower-*`, `podium-*`, `shaft-*`, `towers/*.json`, `tower-table.json`, `kit*.json`, `kit-classify.ts`, `miami-brickell-downtown.ts`); `massing-builder.ts`; ground/DEM, crossings, residency/streaming, marinas.

**Shared, additive only:** `miami-blockout-view.ts` (one hook line per landmark, like `FREEDOM_TOWER_ID`), `places.ts`, `CREDITS.md` (+ `pnpm assets:credits`), `approximations.md`, `registry.ts`, `tables.ts`, `data-hash.ts` (regenerate only), `furniture.ts`, `street-lights.ts`, `street-trees.ts`.

## 8. Regen order after any data change

`pnpm --filter @game/miami museum-park` → `python3 blockout.py --check` and `python3 grid.py --check` (in `tools/miami/py`, `pip install -r requirements.txt`) → `pnpm miami:trees` / `pnpm miami:lamps` / `pnpm miami:furniture` if you changed those → `pnpm --filter @game/miami place-list` if sites changed → **`pnpm miami:hash` last** → `pnpm assets`. Never hand-edit generated files. Restart the dev server after the hash changes or clients reload forever.

## 9. Done looks like (per PR)

- Reads as the real place from its `?at=` link, realistic, not cartoon. Roof heights within ±0.5 m of LiDAR, footprints within 0.5 m. No invisible walls, no walking into hollow shells.
- **Real-game screenshots from a headless browser** (`tools/miami/podium-shots.mjs --camera x,y,z,tx,ty,tz --name N --out DIR` works for any Miami spot): Low and Medium, day and `&time=22`, one phone viewport, plus a side-by-side with a credited reference photo. Put them in the PR body as attachments, or commit small JPEGs under `docs/miami/review/<ticket>/` (the owner can't easily open branches). Link `https://goytheftauto.live/?at=<place>`.
- Triangle and draw counts at the perf positions in the PR body; Vitest for any geometry rule (counts, caps, collider = drawing).
- `npx vitest run <file>` for single files; one `gh run watch <id> --exit-status` per CI wait; push WIP every ~30 minutes and comment on #1475 at each milestone; start a fresh session at ~150k tokens rather than compacting.
