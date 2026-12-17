# CLAUDE.md

Browser open-world multiplayer crime sandbox (fictional Miami bay), realistic visuals. Keep the game's name out of code identifiers, package names and URLs. Area rules live in nested CLAUDE.md files that load only when you work in that directory; don't read other areas.

## Where to look (open only what applies)
- Docs map (design, plan, online, destruction, fish, audio, Miami...): `docs/INDEX.md`. Commands, URL flags, deploy, CI detail: `docs/DEV-OPS.md`. In Miami, `?at=ocean-drive-night&time=22&crowdtest=300&stats` adds up to 300 debug candidates to the pedestrian renderer only. Omit `crowdtest` for normal play.
- Dev only, `?decokit` opens the labelled Miami facade samples. For neon, use `?decokit=signs&quality=low&time=22`.
- Nested rules: `packages/client`, `packages/server`, `packages/shared`, `packages/shared/src/world/miami`, `tools/assets`, `tools/miami`.
- Commands: `pnpm typecheck | lint | test`, one file: `pnpm test -- <file>`, `pnpm dev`, `pnpm assets`, `pnpm e2e --trace off`. e2e specs import `test`/`expect` from `e2e/fixtures.ts`.
- Old reference game: https://github.com/BigOleHealz/crowd-sourced-game (`reference/claude-systems/`). Read for gameplay/sync; don't copy rendering.

## Universal rules
1. Server is authoritative; no rubber-banding. Port the old game's sync closely.
2. Reuse existing assets in `assets/`; scale/tint existing models for low-value variants. New free assets (CC0, then CC BY) get a `CREDITS.md` entry + `pnpm assets:credits`. No Megascans/Fab, no stylised low-poly packs. Assets are referenced by manifest id.
3. Performance is a feature: budgets in `docs/PLAN.md`, never raise them; nothing may leak (everything loaded must unload). Server is 0.5 CPU / 512 MB: measure, don't guess.
4. Tests: Vitest for simulation/server logic, Playwright for multiplayer sync, a regression test for every bug fix. Never skip, disable or loosen a test to get green.
5. Keep tokens lean: read code before screenshots, re-run only failing tests, pipe logs through `tail`/`grep`, read files by range. Be honest when a realism target is unreachable in the browser.
6. TypeScript strict, ES modules. Units are metres, seconds, radians; +Y up.
7. Branches: short descriptive names (`vehicle-handling`), no `claude/` prefix. Small PRs. Merge your own PR once `CI passed` is green, except `feature-request` PRs (owner only). Doc-only PRs: `[skip render]` in the merge commit. Label `full-ci` only for netcode, e2e/perf specs, tick hot path or CI workflows.
8. Never commit secrets (`AUTH_SECRET`, `GOOGLE_CLIENT_ID`, `DATABASE_URL`, `AUTH_DEV_SECRET`).

## Subagent brief template (use when delegating)
```
Goal: <one sentence>
Files to touch (3-8): <paths>
Relevant traps: <only those from the nested CLAUDE.md / docs for this area>
Done when: <test or check, plus screenshot for visual changes>
Don't explore beyond this. Open only the docs listed above; don't read CLAUDE.md files outside the dirs you edit.
```
