# tools/assets rules
gltf-transform pipeline (meshopt, LODs, WebP/KTX2 textures, material sets, building kit in `kit.ts`, manifest). Source `assets/` is never edited in place; the pipeline writes `dist-assets/`.
- `pnpm assets` is cached (~2.5 min cold). When it says encodes were new, commit `assets/ktx2-cache`.
- New asset: record source and license in `CREDITS.md`, run `pnpm assets:credits` (a test fails when stale).
- `pnpm assets:audit` shows size/triangles/textures per model. Details: `docs/DEV-OPS.md`.
