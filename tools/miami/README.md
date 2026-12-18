# tools/miami: real Miami data pipeline (MI0)

Builds `assets/miami/` and `docs/miami/approximations.md` for the real-Miami area ([docs/MIAMI-ISLAND.md](../../docs/MIAMI-ISLAND.md)) from clean sources only. Nothing here runs in the game build; the outputs are committed. County GIS data is a cross-check only and never reaches `assets/`.

| Step | Script | Source | Writes |
| --- | --- | --- | --- |
| 1 | `py/overture.py` | Overture Maps 2026-11-18.0 GeoParquet on S3 (OpenStreetMap-sourced features only), NOAA CUSP shoreline from the pinned packet | `.cache/footprints.json`, `.cache/building-parts.json`, `assets/miami/streets.json`, `rail.json`, `landuse.json`, `shoreline.json` |
| 2 | `py/lidar.py heights` | NOAA 2021 Miami-Dade LiDAR, COPC tiles on S3 (`py/lidar-tiles.json` indexes the 374 tiles: the Miami sea's 282 and, since #1335, those under Key Biscayne and southern Virginia Key) | `.cache/heights.json`, `.cache/part-heights.json` |
| 3 | `py/landmarks.py` | the research packet's landmark and nightlife CSVs at commit `7bc65fb` | `.cache/landmarks.json` (+ `.cache/landmark-crosscheck.json`, county ids, local only) |
| 4 | `py/build.py` | the three above + Overture places (to pick a landmark's footprint) | `assets/miami/buildings.json`, `landmarks.json`, `meta.json`, `docs/miami/approximations.md` |
| 5 | `py/handfix.py derive`, then `apply` | NOAA 2021 LiDAR roof plan + the shipped OSM outlines | `py/handfix.json` (committed); `apply` patches `buildings.json`, `meta.json` and the register in place (build.py also applies it) |
| 6 | `py/coast.py` | `assets/miami/shoreline.json` (NOAA CUSP) + `landuse.json` (OSM beach and sand) | `packages/shared/src/world/miami/coast-data.ts` (the game's Miami lands, MI3) |
| 7 | `py/blockout.py` | `assets/miami/buildings.json`, `streets.json`, `landuse.json`, `landmarks.json`, `appearance.json` (1428 Brickell's framed floor) + the lands in `coast-data.ts` | `packages/shared/src/world/miami/blockout-data.ts` (MI3: buildings as massing, streets, grass and sand, each building's cell and each tile's district; lazy, not in the shared index) and `assets/miami/tiles/index.json` (F1: districts as tile sets, per-tile boxes and counts) |
| 8 | `py/codex_civic.py` | Codex lane A civic drops via `codex_sources` (git blobs of `codex/miami-specs-7a`, including 4a–6a. Layers the 6a and 7a photo deltas over 5a and reads 6a site controls separately) | `assets/miami/civic.json`; merges 20 civic rows into `landmarks.json` and `landmark` into `buildings.json` (a full `landmarks.py`/`build.py` run does the same through `civic.json`); a Phase notes block in `docs/miami/approximations.md` |
| 8b | `py/codex_sb_landmarks.py` (`--plot DIR` draws the data plot) | Codex handoff-2 South Beach additions (git blobs of `codex/miami-specs-2`; handoff-3's newer rows and stand positions on `codex/miami-specs-3` as cross-checks and locators only), `buildings.json`, `streets.json`, `landuse.json`, `shoreline.json`, Overture places (locator), NOAA 2021 LiDAR (COPC range reads, the Ocean Rescue HQ roof) | `assets/miami/sb-landmarks.json` (#1333, packet-local); merges 28 rows (Post Office filled, not replaced) and the Park Central, Delano and Congress roofs into `landmarks.json`, `landmark` into `buildings.json`, and its block plus the Spot checks table into `docs/miami/approximations.md`. Run after `codex_civic.py`; `landmarks.py`/`build.py` do the same from `sb-landmarks.json`. Re-run `places.py` after it (landmark hotel names) |
| 8c | `py/nightlife.py` (`--plot DIR` draws the two data plots, `--check` verifies) | the pinned `nightlife-southbeach.csv` + Codex handoff-2 `nightlife/nightlife-southbeach-additions.csv` and `nightlife-brickell.csv` (in the repo), `landmarks.json`, `buildings.json`, Overture places (locator) | `assets/miami/nightlife.json` (#1334, 34 venues, packet-local); the nightlife names (parodies in `landmarks.DECO_NAMES`) and the two pending venue footprints into `landmarks.json`, `landmark` into `buildings.json`, its block in `docs/miami/approximations.md`. Run after `codex_sb_landmarks.py`, then `places.py` (a venue's name goes only on its own footprint) |
| ground | `py/ground.py` | the five handoff-2 4 m NOAA 2021 DEM GeoTIFFs (`docs/miami-recreation/handoff-2/ground/`), `MSL_NAVD88` from shared `frame.ts` | `assets/miami/ground/ground.bin` + `ground.json` (#1338: the DEM simplified to a crack-free quadtree of planar triangle pairs within 0.25 m of it on land outside buildings, one 65 x 65 table per 256 m tile at 4 m holding that surface, NAVD88 in millimetres, raw-deflate per tile, plus each tile's quadtree as `leaves`; packet-local tile indices). Also reads `buildings.json` (footprints the surface needn't follow). `--check` fails on stale files; after a regenerate run `python3 py/ground_controls.py` (the bridge survey's ground controls in `crossings.json`), `python3 py/waterfront.py` (crests read the DEM), then `pnpm miami:hash`. `py/ground_report.py` writes `docs/miami/ground-report.md` (bridge ends and seawall crests against the DEM) |
| heroes | `src/hero-footprints.ts` (`pnpm --filter @game/miami hero-footprints`) | `assets/miami/buildings.json` and `MIAMI_HEROES` | `assets/miami/hero-footprints.json` (the hero hotels' footprints the client reads; run after steps 4 or 5 or a new hero; `src/facades.test.ts` fails while it is stale) |
| podium roofs | `py/podium_roofs.py derive` | `assets/miami/buildings.json` (the parts the contamination rule fires on: at most 12 storeys, roof over 60 m), NOAA 2021 LiDAR (COPC range reads over each part, about 20 s in all; needs `numpy`, `shapely`, `laspy`), `py/handfix.json` (`lidarShift`) | `py/podium-roofs.json` (#1422 AC2, committed: per part the class-6 median roof on its plan 2 m inside its edge and 5 m clear of every taller part, its spread, the share of points over 60 m there and over the whole part). Heights only, no frame. Run after a `buildings.json` change that adds or moves such a part, **before** `blockout.py`, which builds each part to its measured roof (reading the file needs none of those libraries) |
| towers | `src/towers.ts` (`pnpm --filter @game/miami towers`) | the blockout (`blockout-data.ts`), `assets/miami/buildings.json` (parts and their LiDAR roofs), `landmarks.json` (facade rows), `py/podium-roofs.json`, the hand records `assets/miami/towers/*.json` (podium and shaft sections; every shaft value with a provenance, checked by `checkTowerRecord` before anything is written) | `assets/miami/tower-table.json` (#1422, #1385: one entry per tower and per adjoining podium for the tower kit, each with its podium and its shafts; packet-local, in `MIAMI_DATA_HASH`). `pnpm assets` builds it into the data tables `miami/<district>-towers` (one JSON section per packet-local tile) and `miami/towers`; there is no generated TS module. Run after `blockout.py`, a facade ingest or a record edit, then `pnpm miami:hash` and `pnpm assets`, and restart a running dev server (the data hash changed). `src/towers.test.ts` fails while the table is stale or a record breaks the schema; `tools/assets/src/miami/tables.test.ts` holds the built district tables under 120,000 bytes (75 KB now). Order: `podium_roofs.py derive`, `blockout.py`, `towers`, `miami:hash`, `assets`. `podium-shots.mjs` takes the podiums' screenshots in the running game (fifteen views, Low and Medium, day and night) and `shaft-shots.mjs` the shafts' (twenty-four views, and with `--measure` the perf gate's eight headings: draw calls and triangles with the shafts' share) |
| grid | `py/grid.py` | `assets/miami/buildings.json` | stamps each building's `owner` point (area centroid, or a point inside the footprint) and 64 m `cell` (F1, #1569); build.py and `handfix.py apply` do the same. `--check` fails on stale stamps |
| 9 | `py/crossings.py` (then `py/crossings_bake.py`, which it runs) | `py/crossings-manifest.json`, `assets/miami/streets.json`, NOAA 2021 LiDAR (classes 17 and 2), the packet's deck controls; the bake reads the lands in `coast-data.ts` | `assets/miami/crossings.json` (MI4 decks), then `sections`/`road` in it and `packages/shared/src/world/miami/crossings-data.ts` (runtime copy + seawall landings, #1570) |
| places | `py/places.py` (with `py/places_map.py`, `py/parody.py`) | Overture Maps places 2026-11-18.0 (CDLA-Permissive-2.0 and CC0 sources only) + `assets/miami/buildings.json`, `streets.json`, `landmarks.json`, `tiles/index.json` | `assets/miami/places.json` (#1342: businesses on their footprints, storefront types, generated parody names, packet-local) and `py/places-name-hashes.json` (hashes of the real names the no-real-name test checks); shipped as the table `miami/places`. `--check` fails on stale files. Re-run after `blockout.py` or a footprint change |
| furniture | `py/furniture.py` | Codex handoff-2 `ground/street-furniture.csv` (newest in lane b, `codex_sources`) + `assets/miami/streets.json`, `landuse.json`, `shoreline.json` | `assets/miami/street-furniture.json` (#1340: mapped bus stops, shelters and lamps packet-local and tied to streets, the 15 streetscape typologies matched to street ids, Ocean Drive's design controls, a default per street class); read with `shared/world/miami/furniture.ts`. `--check` fails on a stale file. Re-run after `overture.py` or a street change |
| waterfront | `py/waterfront.py` (plots: `py/waterfront_plot.py OUT_DIR`, needs matplotlib) | `assets/miami/shoreline.json` (NOAA CUSP), `water/seawalls.json`, `water/delta-7c.json`, `water/port.json`, `water/marinas.json`, `water/beach.json`, `landuse.json`, `buildings.json`, `streets.json`, the shipped DEM `ground/`, and the raw handoff-2 `ground/seawalls.geojson` and `islands/*/features[-v2].geojson` on main (each frame-checked) | `assets/miami/waterfront.json` (#1341: every metre of CUSP shore in the sea typed, hard edges with a NAVD88 crest and its basis, Codex reaches off the shore, promenades, piers/breakwaters/berths/marinas; packet-local); read with `shared/world/miami/waterfront.ts` (`edgeAt`, `crestAt` for interval basis and allowance, `crestYAt` for elevation). `--check` fails on a stale file. Re-run after `overture.py`, `codex_water.py`, `codex_water_7c.py` or a DEM change |
| islands | `py/islands.py` (+ `py/beyond.py`, `py/footprint_source.py`) | the packet's 17 NOAA CUSP island outlines (`docs/miami-recreation/data/islands/`), the handoff-2 island collections (frame-checked), Overture 2026-11-18.0 buildings and NOAA 2021 LiDAR for Key Biscayne and southern Virginia Key | `island` on every island building in `buildings.json` (build.py calls it too) and the post-2021 statuses; `beyond.py` writes `assets/miami/buildings-beyond.json` (#1335: buildings centred south of the sea, `beyondSea: true`); the island block of `docs/miami/approximations.md` (coverage, heights vs the packet, controls, placement checks, uncovered lands). `--check` fails on stale tags or a stale block. `--footprints osm` (default) is the footprint source switch; `county` refuses without `--county-clearance <letter-ref>` |
| island realm | `py/island_realm.py` (`--plot DIR` draws one plot per island group, `--check` verifies) | the packet's 17 NOAA CUSP island outlines (archive SHA-256 checked), terrain and vegetation summaries, the 34 waterfront/landmark controls and height controls, the 10 m vegetation proxy and the Miami Beach tree points (`docs/miami-recreation/data/islands/`), the handoff-2 island collections (all frame-checked), `streets.json`, `landuse.json`, `buildings.json`, `coast-data.ts`, and Overture 2026-11-18.0 segments over the islands (OSM access tags; cache `overture-islands`, ~4 s) | `assets/miami/islands.json` (outlines unsimplified with holes, record/ring ids, DEM summary, `beyondSea`, road `access`), `island-streets.json` (island tags and OSM `access` on streets.json segments; native-OSM ways and the parts past the sea wall with geometry and `widthSource`), `island-features.json` (OSM public realm), `island-landmarks.json` (34 controls with stated uncertainty), `vegetation-density.json` (0..1 hint per world 64 m cell, tree counts only); all packet-local (#1336). Also its block in `docs/miami/approximations.md` (the placement diff). Re-run after `overture.py` or `coast.py` |
| lidar traces | `py/lidar_trace.py` (`--plot DIR` draws one plot per island, `--check` re-traces and verifies) | NOAA 2021 Miami-Dade LiDAR (classes 2 and 6, lidar.py's tile cache), `assets/miami/islands.json` (#1336, the land mask), `buildings.json` and `buildings-beyond.json` (the shipped footprints), `streets.json` and `water/port.json` (the two changed sites); the packet's county layer is only counted for the register | `buildings.json`: one `footprintSource: 'lidar-trace'` record per 2021 roof on an island in the Miami sea that no shipped footprint covers (#1337, `osm: null`, id `ot-lt-<island>-<n>`), `footprintSource: 'osm'` on every OSM record, `traceShape: 'oblique'` on the few curved or diagonal traces, `extends` on a trace that continues an OSM building, `meta.lidarTraces` (method, per-island roof coverage); `meta.json` counts; its block in `docs/miami/approximations.md` (counts against the county's, coverage, limits, Fisher massing). Run after `islands.py`; re-run after any step that changes OSM footprints (`build.py` keeps the committed traces, `--check` says if they are stale). ~4.5 min with the tiles cached (142 tiles, ~1.2 GB) |
| move | `py/reframe.py` (`--to-local`: convert a pre-#1644 branch's world-frame data once) | `frame.SEGMENTS` / `MIAMI_ORIGIN` | checks the move is whole 256 m tiles each way and re-runs the generators (`coast.py`, `blockout.py`, `crossings_bake.py`); then `pnpm miami:hash`. The data is packet-local and never moves. |
| check | `py/county_check.py` | the packet's county footprints and heights | a report outside the repo (`/mnt/project-files/miami-island/mi0/county-crosscheck.md`) |

```
pip install -r tools/miami/py/requirements.txt
cd tools/miami/py
python3 overture.py                     # ~30 s cold; cached in tools/miami/.cache (gitignored)
python3 lidar.py heights --footprints ../.cache/footprints.json --out ../.cache/heights.json --shift 0.25,0.75
python3 lidar.py heights --footprints ../.cache/building-parts.json --out ../.cache/part-heights.json --shift 0.25,0.75
python3 landmarks.py
python3 build.py                        # applies py/handfix.json
python3 handfix.py derive               # only to re-trace: Clevelander outline, tower shafts (~10 s, 25 tiles)
python3 handfix.py apply                # patch the shipped files without a full rebuild
python3 coast.py                        # Miami lands -> shared coast-data.ts; also lists buildings and streets over water; --plot out.png draws it
python3 codex_sb_landmarks.py           # #1333: South Beach additions (after codex_civic.py); then places.py
python3 nightlife.py                    # #1334: nightlife table (after codex_sb_landmarks.py); then places.py
python3 name_rules.py                   # #1515: nameRule on every landmark row; run after every step that writes landmarks.json
python3 facades.py                      # #1332: refresh the facade fields and report after partial landmark updates
python3 facades.py --check              # offline check of both generated files against the handoff-2 v3 pair
python3 grid.py                         # owner points + cells into buildings.json (build.py does it too); --check to verify
python3 podium_roofs.py derive          # #1422: podium parts' own roofs from the LiDAR -> py/podium-roofs.json (~20 s, network); before blockout.py
python3 blockout.py                     # MI3 blockout -> shared blockout-data.ts + tiles/index.json (run after coast.py); --check to verify
python3 crossings.py                    # MI4 decks (needs the LiDAR cache); runs crossings_bake.py
python3 crossings_bake.py               # re-bake game heights + landings only (after coast.py or a manifest tweak), no network
python3 beyond.py                       # #1335: Key Biscayne + southern Virginia Key -> buildings-beyond.json (~3 min cold)
python3 islands.py                      # #1335: island tags + the register's island block; --check to verify
python3 island_realm.py                 # #1336: island land, streets, public realm, controls, vegetation; --check, --plot DIR
python3 lidar_trace.py                  # #1337: LiDAR-traced island footprints (after islands.py); --check, --plot DIR
python3 county_check.py                 # optional, local report
python3 lidar.py spot                   # optional: the method against the packet's LiDAR controls
cd ../../.. && pnpm --filter @game/miami place-list   # #1515: the place list (links and map pins) from the tables above
pnpm test -- tools/miami                # spot checks, register coverage, appearance vs status, rights
```

**Credits (#1558):** every file in `assets/miami/` and every source it names must be credited. Add the file to the `Files:` of each source bullet it reads in `CREDITS.md`'s `## Miami map data (assets/miami)` section (or add a bullet, shape `- **Title**: Author. Licence, url. Files: `a`, `b`.`; `Files: (pending #NNNN)` for data not shipped yet), run `pnpm assets:credits` and commit `packages/client/src/credits-data.json`. `tools/assets/src/credits.test.ts` fails on an uncredited file, an uncredited source family in `water/sources.json` or a table's `meta`, a stale `credits-data.json` and any image under `assets/miami/`.

The LiDAR pass reads each needed tile whole (classes 2 and 6 kept) and caches it under `.cache/lidar/` (about 4.3 GB for the whole area; ~5 minutes cold). DuckDB's httpfs extension can't be downloaded in cloud sessions, so Overture is read with pyarrow over HTTPS range requests.

**Frame:** UTM 17N, `local x = E − 587042.398`, `z = 2851015.762 − N`, world = local + `MIAMI_ORIGIN` = (4500, −8188) (north of the original map since 2026-12-11; it was (4500, 4100)). `MIAMI_ORIGIN` is repeated in `py/frame.py`, `src/data.ts` and shared `world/miami/frame.ts`, and the segments table in `py/frame.py` `SEGMENTS` and `frame.ts` `MIAMI_SEGMENTS`; `src/frame.test.ts` ties them. Every committed data file is packet-local and says `"frame": "packet-local"` (#1644); generators read it placed (`frame.load_placed`, the keys in `tools/miami/frame-fields.json`) and a world-metre writer writes through `frame.unplace`. Only the generated modules hold world metres. The NAD83(2011) LiDAR sits about 0.25 m east and 0.75 m south of OSM footprints (measured on 390 isolated OSM buildings); `--shift 0.25,0.75` moves outlines by that only while sampling.

**Hand fixes (`py/handfix.py`):** outlines OSM gets wrong are redrawn from the LiDAR roof plan (class-6 points rasterised at 0.5 m, fitted with right angles or simplified, ≤ 16 corners, clipped to the neighbours' OSM footprints; `outlineSource: 'lidar-2021-hand'`), and each `tower-in-podium` polygon gets either a shaft part traced from the LiDAR (`pt-lidar-<id>-<n>`) or `towerIds` naming the neighbouring OSM tower whose roof overhangs it.

**LiDAR-traced footprints (`py/lidar_trace.py`, #1337):** where OpenStreetMap has no outline, the islands inside the Miami sea get footprints traced from the NOAA 2021 LiDAR itself (CC0). Per island (its in-sea land from `islands.json`):

1. Class-6 returns at least 2.5 m above the class-2 ground (a 4 m median grid, gaps filled from neighbours) are rasterised at 1 m; a 3×3 closing fills single-cell gaps (dark roofs, glass).
2. Cells covered by a shipped footprint (OSM, hand fixes, `buildings-beyond.json`), moved by the LiDAR shift (0.25 m east, 0.75 m south) and buffered 1 m, are removed; a 3×3 opening drops strips under 3 m wide (eaves, walls, the rim of an OSM footprint drawn a little small).
3. 4-connected components of at least 20 m² are kept where at least half their cells lie on the island's land (boats at berths are dropped), islands.py's point-on-surface rule tags them with the island, and their centroid is inside the Miami sea.
4. Levels: the component's returns are rasterised again at 1 m in its dominant orientation's frame (the angle, mod 90°, that most of its outline length lies within 10° of; edges beside a shipped footprint, which follow its cut, do not count), so its walls run along the cells. Each cell's roof height (median; gaps filled; 3×3 median) splits it where neighbouring cells differ by 1.25 m or more (a wall between decks; a pitched roof or a ramp rises less per cell); pieces under 100 m² (stair and lift housings, plant rooms) join the neighbour they share most border with, and neighbours whose median heights differ by under 2.5 m join. Each level is its own trace with its own height, so a parking podium with decks at 14.5, 9.6 and 6.5 m is three traces, not one box at the top deck's height.
5. Outline of a level: its oriented rectangle where it is under 60 m² or fills 85% of it (within 2 m); else its cell edges simplified rectilinear: jogs shorter than 2 m go, shortest first (a step becomes one wall at the length-weighted level; a bump or notch under 2 m deep goes), so every corner stays exactly 90°. The cells are first grown 3 cells into the roof under the shipped footprints' 1 m buffer and into the higher levels, so the trace reaches its neighbour and is then cut by it (step 6): walls they share are the neighbour's own. Where a free wall of 12 m or more runs over 10° off the axes (curved or diagonal buildings), or the rectilinear outline would leave its cells in a band wider than 2 m, the level is tried in its own orientation; failing that it is the Douglas-Peucker (1 m) outline with its near-axis edges squared, flagged `traceShape: 'oblique'`. Every outline is set in 0.5 m (a cell any return falls in reaches half a cell past the wall on average). Courtyards of 50 m² or more stay as holes.
6. No doubles (AC6): a level whose own traced cells overlap shipped footprints by more than 10% of their area is dropped (`against_shipped`); every other trace is cut by the shipped footprints, the higher levels of its roof and the traces before it, so no trace overlaps another footprint; pieces left under 20 m² or under 2 m wide everywhere go. A trace on a site that changed after 2021 (`CHANGED_SITES`: the demolished Mandarin Oriental, Terminal G's construction envelope), or within 3 m of a footprint built after 2021 (Terminal AA: the 2021 roof there is its predecessor), is dropped.
7. Height: the MI0 method on the shipped outline (class-6 P90 inside, 2 m in, or 1 m in and then the outline itself where it is too narrow, as MI0), minus the class-2 P50 in a 3–12 m ring round the whole roof (all its levels: round an upper deck the ring would land on the deck below, which the LiDAR partly classes as ground); traces under 2.5 m or with no ground are dropped. MI0's `lidarFlags` (`few-points`, `ground-from-wider-ring`, `multi-level` with `roofTopM`) are recorded as on OSM records.
8. `extends`: a trace within 1.5 m of an OSM footprint in `buildings.json` whose roof is within 1.5 m of its own carries `extends: '<that building id>'` (the one it shares most outline with): it is the rest of a building OSM draws too small, and the island builds merge it into that building instead of building a second box.
9. Outlines go back by the LiDAR shift into the OSM frame and are written at 0.01 m packet-local like every other record (#1644: the run reads the data placed, `frame.load_placed`, and writes it back through `frame.unplace`, so a move of the frame changes no trace; an oblique outline whose rounding would cross itself is snapped to the 0.01 m grid by GEOS instead, keeping it valid); ids by island, ordered by centroid north to south, then west to east. Deterministic: the same tiles give byte-identical output.

Coverage (the primary test, `src/lidar-trace.test.ts`): per island, the share of its class-6 cells (on the land or within 30 m, less the changed sites) within 1 m of a shipped footprint or a trace, in `meta.lidarTraces.islands`; every island is at 90% or more. Traces are low-confidence shapes: `blockout.py`, `places.py` and `waterfront.py` leave them out until the island build tickets place them, and the kit classifier (#1348) gives them no hand-detailed facades. Key Biscayne and southern Virginia Key (beyond the sea) are not traced. No county polygon is read to make a trace: the county layer is counted in the register only, and a test fails if a trace shares 3 or more vertices (within 0.05 m) with a county polygon. The data tests (squared corners, no overlap with any footprint, `extends`, vertex counts) read the committed JSON, so they run in CI without Python.

**Heights:** LiDAR class-6 P90 inside the footprint (2 m in) minus class-2 P50 in a 3–12 m ring, the packet's own method; then published/planned heights for buildings that changed after 2021, OSM tags, levels × 3.2 m, an area estimate. Every record carries `roofSource` and `roofConfidence`; every estimate is in the register.

**Open:** `MSL_NAVD88` (NOAA Virginia Key 8723214 datums) couldn't be looked up: tidesandcurrents.noaa.gov is not on the cloud network allowlist. Put the datums in `py/msl.json` (`{station, epoch, MSL_m, NAVD88_m, MSL_NAVD88_m, source_url}`) and re-run `build.py`.

**Blockout (`py/blockout.py`, MI3):** the buildings of the four districts and the mainland and Miami Beach `outer` ones whose centroid is on a built land (Miami Beach and its sand and north end, Downtown, Spring Garden, Brickell, Brickell Key; never the bay's islands), each as prisms (outline and holes, ground to `roofM`; with OSM parts, the base to the lowest part's roof and each part above it); streets cut at their `bridgeAt`/`tunnelAt` ranges and clipped to those lands; parks and grass clipped to them less the beach, beach and sand to them. Quantised to 0.1 m, varint steps in base64 strings (the format is in the script's docstring and `shared/world/miami/blockout.ts`, which decodes it). Deterministic. `pnpm test -- tools/miami` checks it against the sources (outlines within 0.1 m, the right buildings in, streets on land). The client loads it as its own chunk inside the lazy Miami view; the server's Miami zone imports it (`@game/shared/miami-blockout`).

**Kit types (`src/kit-classify.ts`, MI7 #1348):** `pnpm --filter @game/miami kit` gives every footprint and part in `buildings.json` a kit type, era, seeded variant and the name of the rule that chose it, and writes `assets/miami/kit.json`; `pnpm --filter @game/miami kit -- --check` exits 1 when it is stale (`src/kit-classify.test.ts` checks the same). It reads committed tables only and takes about 2 s, so it never waits on the LiDAR: `py/build.py` and `py/lidar_trace.py` call it last (`py/kit_step.py`, tested by `py/test_kit_step.py`). The rules are one ordered table, `KIT_RULE_TABLE` (first match wins), with every threshold in `KIT_THRESHOLDS`; hand fixes go in `assets/miami/kit-overrides.json` (format in its `meta`) and the 100 spot checks are `SPOT_CHECKS` in the test. `pnpm assets` ships it as `miami/kit`; see it on the full map with `?kitmap`.

## South Beach sand widths (#1218)

Run `pnpm --filter @game/assets exec tsx ../miami/src/beach-sections.ts` from the repository root. Add `--check` to exit with status 1 if any width differs by more than 5 m from [the three 2023 controls](../../docs/miami-recreation/data/coastal-section-controls.csv).

The report cuts the decoded `MIAMI_BEACH_SAND` polygon at each control's latitude. Its western edge includes dunes. The target starts farther east at the vegetation edge. The eastern edge follows NOAA CUSP. The two edge deltas compare the polygon with the controls, while `cuspDelta` compares its eastern edge with `assets/miami/shoreline.json`. Positive deltas point east.

For context, `photo` interpolates the estimated vegetation line and the imaged waterline in `assets/miami/water/beach.json` (2023-10-21 imagery). It never replaces the built width. The Vitest checks cover the measurement and the CUSP fit. The separate `--check` comparison still flags all three widths until the dune and exposed sand are distinguished.

## Codex research drops (ingest)

`py/codex_sources.py` resolves the newest file per name from the `codex/miami-specs-*` branches (`LANES` lists the branch per lane; newest handoff folder, then highest `-vN`, wins). Three re-runnable ingests read it and write `assets/miami/`:

| Lane | Script | Writes |
| --- | --- | --- |
| a civic | `py/codex_civic.py` | `civic.json`, civic rows in `landmarks.json`/`buildings.json` |
| b photos, looks, transit | `py/codex_appearance.py` | `appearance.json`, `transit.json`, `photo-register.json` (references only, no images), `photo-credits.json` |
| c water, ground, crossings | `py/codex_water.py` (+ `codex_water_bathywest.py`, `_bridges.py`, `_port.py`, `_ground.py`, one per 6c dataset, hooked in) | `water/` (bathymetry.bin + json, bathymetry-west.bin + json, seawalls with crest audit, beach, grade breaks, bridges with interstate/Venetian/Signature tables, marinas with X44 bed, port with tunnel portals, berth caps, crane rails, sources) |

For [#1346](../../docs/miami/civic-sites.md), run `python3 tools/miami/py/codex_civic.py` from the repository root with the 7a ref available. The [AC4 photo supplement](../../docs/miami/civic/photos/ac4-supplement.csv) adds reviewed file pages after the handoff layers. It keeps capture dates, credit, licence and subject notes with each link. Check `floorToFloor.basis` and `podium.basis` before using a measurement. A range can have no scalar. Only `unknown` is an unresolved interval. The ingest also writes the [combined AC4 selection](../../docs/miami/civic/photos/landmark-photos-additions.csv) in the original 14-column format. The separate `civic_sheet.py` command in the site register draws the local review sheets.

New drop (e.g. 6a): `git fetch origin 'refs/heads/codex/*:refs/remotes/origin/codex/*'`, add the branch to `LANES`, run the script, run `pnpm exec vitest run tools/miami`. County-derived values are dropped and counted; photos never ship.

Lane c tables are packet-local metres (no world coordinates), so a `MIAMI_ORIGIN` move never touches them A dataset whose rows cite a county source is dropped row by row (counts in `water/sources.json`); FDOT values stay. New 7c drop: add its branch to `LANES['c']`, fetch, run `python3 codex_water.py`, then `pnpm exec vitest run tools/miami`.

**Crossings (`py/crossings.py`, `py/crossings_bake.py`, MI4 + #1570):** `crossings.py` measures each carriageway in the manifest (OSM plan, LiDAR deck every 5 m, packet controls kept as `s` + height only). `crossings_bake.py` is pure and offline: sections by CUSP land (segment midpoints, water gaps under 30 m joined), twin carriageways moved apart until their decks meet barrier to barrier (`shift`), the game road where it differs from the measured deck (samples steeper than 8% from both neighbours dropped, eased on land to the flat street at ≤ 4%, open ends on land ramped down at ≤ 7.9%, ends joined end to end at one height, then a design pass that lays the whole profile on AASHTO vertical curves under 7.8%, numpy), and the coast edges each deck lands on (no wall where the soffit is under 2.5 m over the seawall top, parapet without the vehicle rail up to 20.85 m). Deterministic; `pnpm exec vitest run packages/shared/src/world/miami/crossings.test.ts` checks it against the controls, the coast and a drive test.

## Shipping a table to the game (#1551)

The game never reads `assets/miami/` itself: `pnpm assets` builds each registered table into a content-hashed binary
under `dist-assets/miami/` with a manifest id, and the server (`MiamiTables`) and the client's Miami chunk
(`MiamiTablesClient`) load it by that id. To add one (docs/miami/ARCHITECTURE.md section 2, "Data tables"):

1. Add its id to `MIAMI_TABLE_IDS` in `packages/shared/src/world/miami/tables.ts`.
2. Add an entry to `tools/assets/src/miami/registry.ts`: its source files, a schema version, the meta fields it ships,
   and `build`, which returns the sections (per packet-local tile where readers want one tile at a time; columns via
   `encodeColumns`). Keep research-only fields (notes, photo lists, URLs, provenance) out.
3. Add a round-trip case to `tools/assets/src/miami/tables.test.ts` (floats within 1 mm, heights within 0.5 cm).
4. Add its sources to `EXTRA_SHIPPED_DATA` in `tools/miami/src/data-hash.ts` and run `pnpm miami:hash`.
5. Read it with `tables.load('miami/<name>')` (server: from the zone, on wake; client: from the lazy chunk). A decoder
   that turns sections into game structures goes in `packages/shared/src/world/miami/` and stays pure.

Users to come: street furniture (#1340), waterfront/port (#1341), places/civic (#1342), islands
(#1336), nightlife (#1334), island land and realm (#1336, packet-local JSON, not yet a table), bathymetry's reader (#1344), the road graph (#1450).

## Physical bridge profiles (#1339)

From `tools/miami/py`, install `requirements.txt` and run `python3 crossings.py --profiles-only`. This preserves the MI4 route bake. The regular LiDAR rebuild also writes the profiles. `python3 -m unittest test_bridge_profiles` checks rejected input frames, NOAA raster heights and a deterministic rerun. Additional 2 ft DEM tiles download once into `../.cache/profile-dem` and must match the URLs and SHA-256 digests in `profile-dem.json`. Use `--nbi /path/to/FL26.geojson` to refresh the small, public-field-only extract from the [FHWA inventory](https://www.fhwa.dot.gov/bridge/nbi/2026/GeoJSON/FL26.geojson). The remaining OSM lane controls in `bridge_profiles.py` cite way versions. After regenerating, run `python3 grid.py --check`, `python3 blockout.py --check`, then `pnpm miami:hash` and `pnpm assets` at the root.

The OSM intervals below combine by physical structure. A suffix after the Overture prefix identifies the span. Primary stationing follows the travel direction of the selected axis. Intervals on another lane retain their projected start and end distances. Each source row is keyed by span or island bridge ID, station and median. The 2021 survey and the 2026 SNBI structural dimensions have independent boundaries.

| Profile ID | Merged span IDs |
| --- | --- |
| 874663 | a49587bf-1, 1b56fef7-1/2/3, 8fbc754b-1 |
| 874664 | 49015227-1/2/3 |
| 874545 | ad99eeca-2, e19a93c4-1 |
| 874544 | osm-w11129363-1, osm-w42690329-1 |
| brickell-key-drive | 2513baa6-1, e81f70fe-1 |
| macarthur-eb | 2a5772ca-1, 0f4a79b8-1, 434b78ca-1 |
| macarthur-wb | dcfe07e1-1, ee5fd767-1, 8643da6b-1 |
| macarthur-east | 93bfc772-1, 87885114-1, 367ad5ce-1 |
| port-east-ramp | cd7063df-1, 7764b4b7-1 |

For review, install matplotlib and run `python3 profile_plots.py OUTPUT_DIR /path/to/tiles/*.tif` with [NOAA 2023 imagery](https://www.fisheries.noaa.gov/inport/item/71599). The plan uses 579000e2853000n, 582000e2853000n, 585000e2853000n, 579000e2850000n, 582000e2850000n and 582000e2847000n. Transparent regions have no coverage. See [the approximations register](../../docs/miami/approximations.md#physical-bridge-profiles-1339) for the treatment of overlapping estimated ramps, water and unsampled intervals.

### District tables (#1361)

`py/blockout.py` writes the per-tile byte directory and both sets of tiles in
`assets/miami/tiles/index.json`. Building ownership stays in `tiles`. The wider
`viewTiles` set includes causeways, island outlines and street or place records
in otherwise empty tiles. The island coverage rule keeps a tile if the island
covers at least 1% of it or contains the island centroid. This threshold only
controls when to start a download. It never clips a coastline or a collider.

After changing any of those inputs, run `python3 grid.py --check`, `python3 blockout.py`
and `python3 blockout.py --check` from `tools/miami/py`, then `pnpm miami:hash`
and `pnpm assets` from the root. The asset registry emits one directory and
four sets of lamp, tree, furniture and place tables. Keep the complete tables for the server.
The production load and release test lives in `perf/miami-districts.spec.ts`.

### Road graph (#1450)

Use the existing MI0 street release and the matching Overture segment cache. Keep the PBF under the ignored cache. For a new extract, follow the Geofabrik latest redirect and record its dated target with the tags. The committed December 16 extract digest is in the tag file. Only the join is committed.

```sh
cd tools/miami/py
curl -fL --retry 4 https://download.geofabrik.de/north-america/us/florida/florida-261216.osm.pbf -o ../.cache/florida.osm.pbf
python3 street_tags.py ../.cache/florida.osm.pbf --source https://download.geofabrik.de/north-america/us/florida/florida-261216.osm.pbf --fetch
cd ../../..
pnpm --filter @game/miami roads
python3 tools/miami/py/crossings_bake.py  # after width changes, clear I-95 pier stations
pnpm --filter @game/miami roads           # refresh provenance for the new crossing file
pnpm --filter @game/miami exec node --import tsx src/road-audit.ts
python3 tools/miami/py/county_check.py --roads --out /private/tmp/miami-widths.md
python3 tools/miami/py/blockout.py
pnpm miami:od-street
pnpm miami:lamps
pnpm miami:trees
pnpm miami:furniture
pnpm miami:od-cafes
pnpm --filter @game/miami place-list
pnpm miami:hash
pnpm assets
PERF_LAYOUT=roads pnpm --filter @game/server perf:miami
PERF_GROUND=1 pnpm --filter @game/server perf:miami
```

For a normal offline rebuild start at `pnpm --filter @game/miami roads`. Refresh deck links after changing crossings. The county report is local only. For a new street release, rerun the tag join before the road bake. Review the stable IDs and `fallback` IDs in the audit. The checked-in tests reverse source and connector order to detect accidental dependence on file order. The binary is a single little-endian column slab with a string pool and two eight-landmark fields. The sidecar lists its source hashes, lengths and per-part width runs. The map and blockout read those runs offline. The only game input is the `miami/roads` table.

`@game/shared/miami-roads` exports the reader, network view and resumable search. `zone.roads` is null until a successful wake. Its graph is immutable and shared until the last zone releases it. Use `graph.nearby(x,z,r)` to get candidates, then `graph.lane(i).public` and `graph.through(i)` to stay in a returning component. Raw turns include sink approaches. Use `network.limits(i)` and `network.pose(i,s)` for positions and `turnPose(network.turn(i,j),s)` at the join. `graph.points` is packet-local, other position APIs return world metres. Wait for live ground tiles. One `RoadSearch` handles one concurrent plan. Call `begin(from,to)` and budget `advance()` calls until found or unreachable. Read `previous` backwards on success. Never persist a numeric ordinal across releases. Persist lane references as edge ID, direction and order from the driver's left.

On Brickell Avenue, `laneSrc === 'draw'` uses #1229's carriageway split of the five FHWA lanes. The three northbound and two southbound paths follow the closed leaf surface. The immutable graph cannot authorize entry. Consumers must check the live drawbridge state before driving onto the span. Brickell Key Drive remains a separate crossing with one playable path each way under #1230 AC4.

In a live local game run `await window.__game.miamiRoads('beach')`, or use `'brickell'`, `'watson'` or `'islands'`. Pass `false` to close the north-up diagnostic map. It needs no URL mode. The graph loads on first request and drops with the view.
