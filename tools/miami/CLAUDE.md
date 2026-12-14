# tools/miami rules
Data ingest for real Miami (OSM, Overture, DEM). Read `docs/miami/ARCHITECTURE.md` (binding contract: dirs, coordinates, grid, schemas) before changing outputs.
- Miami origin is (4500, -8188), north of the original map; use `reframe.py` to move frames (`--to-local` for packet-local data). Older tickets quote the first frame (new z = old z - 12288).
- Data tables are built by `pnpm assets` (see `docs/miami/ARCHITECTURE.md`); no precision beyond the F12 limit (z -16384).
- Reuse existing models for variants; keep parody-name vetoes per `docs/MIAMI-ISLAND.md`.
