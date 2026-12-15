# Human and zombie damage effects · Phase 6 handoff

**Resume release verification on [draft PR #1876](https://github.com/BigOleHealz/Video-Game/pull/1876).** Phases 0A through 5 and the Phase 6 implementation are in place. Release acceptance is open. Start with the [verification update](GORE-RELEASE.md#verification-update--14-december-2026). The original checkpoint and reproduction commands follow below.

## Follow-up checkpoint · implementation 57a1b6d5

The pinned 30-minute control grew 7.23% and preview grew 7.00%. Live and lobby snapshots at both endpoints attribute most growth to compiled code. All retired damage and audio controllers cleared. The 5% absolute limit still applies. High pair slowdown reproduced, and geometry and pool uploads were fixed. Both renderers passed the post-fall round trip. Street and bank audio, including ten printed steps, were reviewed. The unchanged checksum fails on arm64 in both worktrees and passes on x64. The isolated Miami fix from #1832 is included.

Review the final timing on stable power at 60 Hz. Chrome switched to 30 Hz during the last pass. Verify the remaining workspace, browser and production gates. The full-ci label is already present. Keep the draft and all preview controls intact. The original instructions below document how to reproduce each measurement.

## Original task

> Continue Phase 6 on the existing `codex/gore-release` worktree for draft #1876, stacked on #1862. Read `docs/GORE-HANDOFF.md`, `docs/GORE-RELEASE.md` and the complete `docs/GORE.md` in #1829 before coding. Inspect the current implementation and PR head. Follow the ordered checks below, fix verified regressions, add focused tests and update the evidence on #1876. Preserve the side-by-side viewer, all earlier effects, content settings and multiplayer behavior. Keep the development preview opt-in until acceptance. Keep all budgets and tests intact. Report any gaps, leave the PR in draft and do not merge or deploy.

## Verified checkpoint · 14 December 2026

- [PR #1829](https://github.com/BigOleHealz/Video-Game/pull/1829) contains the [full specification](https://github.com/BigOleHealz/Video-Game/blob/73af81acf79ad4b2929f8ab71e2e1b532477e4eb/docs/GORE.md) and [original Phase 0A assignment](https://github.com/BigOleHealz/Video-Game/blob/73af81acf79ad4b2929f8ab71e2e1b532477e4eb/docs/GORE-HANDOFF.md). The design is on `codex/gore-spec` at `73af81ac`. Use §§7–9 for limits, acceptance and deferred work. The old fresh-start instructions are historical.
- [PR #1862](https://github.com/BigOleHealz/Video-Game/pull/1862) on `codex/gore-surfaces` at `6fcdacb1` is the base. It includes the four-level setting, event grouping and life cleanup, fitted wounds, reactions and falls, infected variants, connected spills, contact transfers, surface response and aging.
- The #1876 commits are `983e6977` for implementation and tests, `d06f8274` for fixed appearances and the legacy control, and `f5d78220` for evidence. [Required CI passed on that checkpoint](https://github.com/BigOleHealz/Video-Game/actions/runs/49377900010). Check the current head separately. The full suite was skipped on the draft.
- [Phase 6 review](GORE-RELEASE.md) contains the measurements, sound mix and capture index. [Evidence files](screenshots/gore-release/) include graphic imagery. Preserve the original samples for comparison.

## What Phase 6 completed

| Area | Implementation and evidence |
| --- | --- |
| Spatial sound | [DamageSounds](../packages/client/src/audio/damage-sounds.ts), [GameAudio](../packages/client/src/audio/game-audio.ts) and [SoundBank](../packages/client/src/audio/sound-bank.ts) use credited recordings, seeded alternates, separate take history, distance, indoor reverb and mute. Missing buffers stay silent. Off adds nothing. Reduced adds a muffled impact. Full and Extreme add cloth or wet layers, distinct human and infected voices, first body contact, actual sole prints, landed drops and loose landings. |
| Admission and lifecycle | Peaks were 1/3/5 extra voices on Low/Medium/High, leaving four ordinary mixer slots available. Per life, impacts are limited to one per 100 ms and vocals to one per 2 s. Death or conversion stops living vocals. The scene permits two drips per rolling second. [Stereo recording](screenshots/gore-release/spatial.webm) and [channel readings](screenshots/gore-release/spatial.json) verify direction, mute and out-of-range silence. |
| Rendering and cleanup | Low pools and landed drops share a draw. Bounded pool repainting matched 288 reference tiles. [Spill geometry](../packages/client/src/spill-interior.ts) reuses colors and indices and updates live normals, with a mesh equivalence test. [World teardown](../packages/client/src/main.ts) now disposes the market UI and restores the renderer device-loss callback. |
| Multiplayer | [Playwright](../e2e/gore.spec.ts) used two real WebGL2 clients with scripted room events for Full/Off and Full/Extreme. Authoritative state, movement, seated reaction, conversion, HUD, crawler, intact Mire, fall, respawn and reconnect agreed. Each pair saw eight hits in two matching groups. Only Extreme released a piece. Off had zero added effects. Muted Extreme retained visuals. Rejoin replayed no hits. |
| Viewer and captures | The silent [paired viewer](../packages/client/src/damage-review.ts) keeps Original hits and Preview hits, with repeatable lighting, angles and fixed-step capture. [Visual evidence](GORE-RELEASE.md#what-to-look-for) covers day/night, play distance/2 m, four time points, clothing, skin, car, glass, sand, water, raised deck, overlap and 30/60 fps side and overhead falls. WebGPU and WebGL2 both showed 2 → 0 → 2 assemblies on range changes. |
| Stress | [Final 18 runs](screenshots/gore-release/runs.json) used 792 hits per run, 32 scripted actors including four conversions, moving traffic and more eligible bodies than available assemblies. Tier limits admitted 6/12/16 drawn actors and 0/2/4 assemblies. All cap assertions passed. Timed crowd samples showed zero transfers. Separate saturation tests filled the 32/80 transfer and 96/256 shared decal caps. |
| Local checks | Credits, 261-model asset build, production client build, typecheck, lint, strict checks of the harnesses and 207 focused tests passed. Scoped native Chrome runs passed 12 gore tests, six lobby tests and one audio test across runs with one setup retry. All six production slice checks and lazy-manifest loading passed. See [local exceptions](GORE-RELEASE.md#verification-on-the-worktree) and steps 4–5 below. |

## Next steps in order

### 1. Reopen the existing worktree

From the existing repository, locate the worktree and verify the branch, remote head and base. If the path has moved, use the location listed for `codex/gore-release`. Preserve unrelated work and reconcile any divergence before editing. Keep #1876 based on the Phase 5 branch. Do not merge main into it.

```sh
rtk git worktree list
cd "$HOME/.codex/worktrees/gore-release/goy-theft-auto"
rtk git status -sb
rtk git fetch origin codex/gore-release codex/gore-surfaces codex/gore-spec --no-tags
gh pr view 1876 --json headRefName,headRefOid,baseRefName,isDraft,statusCheckRollup
rtk git log -1 --oneline
rtk git diff --stat origin/codex/gore-surfaces...HEAD
rtk proxy git show 73af81acf79ad4b2929f8ab71e2e1b532477e4eb:docs/GORE.md
node --version
pnpm --version
```

Select Node 22 and pnpm 10.28.0 before running project commands. Install with `pnpm install --frozen-lockfile` if needed. Build with `pnpm assets`. Run the following in a dedicated terminal from this worktree. The measurements use installed Chrome and start their own game servers.

```sh
pnpm --filter @game/client exec vite --host 127.0.0.1 --port 5196 --strictPort
```

In a second terminal in the same worktree, keep separate logs for every run. Run measurements one at a time, with other browser and build work stopped. Compare on the same hardware and browser. The reference was an M2 Pro, 32 GB, macOS 15.8.1 and Chrome 159.0.8154.58. Some previous timing runs overlapped churn.

```sh
export GORE_HOST=http://127.0.0.1:5196
export GORE_LOGS="$(mktemp -d)"
echo "$GORE_LOGS"
set -o pipefail
```

### 2. Isolate heap growth

[Preview](screenshots/gore-release/room-switches.json) grew **7.06%** from 159.46 to 170.71 MB over 236 cycles. [Legacy](screenshots/gore-release/legacy-churn.json) grew **9.16%** from 136.84 to 149.37 MB over 238 cycles. Both failed the 5% limit. Preview started and finished with more heap. All 11 preview exits cleared tracked effects and voices. Geometry and texture counts matched at both endpoints.

1. Inspect [the churn harness](../perf/gore-churn.ts), `main.ts` teardown, `DamagePreview.reset` and `DamageSounds.reset`. For a controlled comparison pin the same guest look on both churn paths, as the benchmark already does. Previous churn sessions used independent guests.
2. Repeat both 30-minute runs below. Each uses Medium Extreme at 960 × 540, eight actors, death, respawn, cell unload/reload and 12 samples at 150 s intervals. Each failed assertion exits nonzero after printing the last sample. Run both commands independently.
3. In a separate diagnostic run, compare retaining paths after exits 2 and 12 and at minutes 5 and 30 after garbage collection. [Earlier lobby summaries](screenshots/gore-release/heap-comparison.json) found zero retired damage or audio controllers and 9.05 MB more compiled code. The cause of the timed growth remains unproven. Track code, objects, backing storage and renderer resources separately. Keep raw snapshots local.
4. Add a regression test for any confirmed retention, fix the owning lifecycle and repeat. Use the unadjusted heap ratio `heap30 / heap5 <= 1.05`. Report a failing baseline separately and require no further regression. Keep the absolute memory miss visible.

```sh
BASELINE=1 pnpm --filter @game/server exec tsx ../../perf/gore-churn.ts | tee "$GORE_LOGS/legacy.log"
pnpm --filter @game/server exec tsx ../../perf/gore-churn.ts | tee "$GORE_LOGS/preview.log"
```

### 3. Profile High and repeat all tiers

The full-minute median p95 was unchanged at 16.7/16.8/33.4 ms on Low/Medium/High. **High pair p95 rose from 16.8 to 33.3 ms in all three pairs.** High delivered 51.63 → 48.22 fps across the full minute and 47.71 → 42.60 fps in the crowd. Medium's worst frame rose from 183.3 to 200 ms. Low peaked at 220 draws on both paths, with one individual pair at 219 → 220. Low peak texture use fell by 43,680 bytes.

```sh
TIERS=high RUNS=3 pnpm --filter @game/server exec tsx ../../perf/gore-benchmark.ts | tee "$GORE_LOGS/high.log"
```

Profile the 10–25 s two-actor interval separately from clean timing. Compare first use, CPU, GPU and missed frames. Check [spill updates](../packages/client/src/viscera.ts), skinned surfaces, pool uploads and shader compilation. An earlier CPU profile attributed 21.6% of samples to the spill surface draw **before** optimization. Re-measure before choosing a fix. Keep the pinned guest and drivers, camera, WebGPU backend, 1280 × 720 viewport and warmup in [the benchmark](../perf/gore-benchmark.ts). Random outfits skewed the original Low result.

After fixes run all 18 comparisons. Inspect the JSON lines for idle, pair, crowd, full-run median/p95, hitches, draws, triangles, texture memory and effect peaks. The script asserts intake and caps. Compare timing and resource deltas separately against [§7 and §8](https://github.com/BigOleHealz/Video-Game/blob/73af81acf79ad4b2929f8ab71e2e1b532477e4eb/docs/GORE.md#7-performance-and-assets). Low/Medium/High permit p95 increases of 0.5/1/1.5 ms, 0/8/16 extra draws and 0/8/16 MiB of additional texture memory within the whole-scene limits. Explain any remaining segment slowdown.

```sh
pnpm --filter @game/server exec tsx ../../perf/gore-benchmark.ts | tee "$GORE_LOGS/all-tiers.log"
```

### 4. Check the remaining local failures and review the final build

- **Local checksum.** The full workspace run reported 6,366 passes, 15 skips and eight failures while edits and browsers were active. Seven passed on a single-worker retry. Reproduce [the remaining case](../packages/shared/src/poly-topple.test.ts#L270) with `pnpm exec vitest run --maxWorkers=1 packages/shared/src/poly-topple.test.ts`. macOS produced `3799376584` instead of `2250498857`. Compare the unchanged test on #1862 under the same runtime and check the first divergent fall before changing shared code.
- **Production Miami entry.** Rebuild and run `pnpm perf:client`. Low and Medium at Ocean Drive and Brickell loaded `/game-assets/miami/map.3ff2a66a15.bin` during startup. Trace the first request against the [district checks](../perf/miami-districts.spec.ts#L190) and reproduce on #1862. Separate pre-existing failures from new regressions. Do not change the checksum, allowlist or budgets to obtain a pass.
- **Visual and audio review.** Recheck the [silent viewer](http://127.0.0.1:5196/damage-review.html?damagePreview=1&gore=extreme&region=abdomen) on both backends. Review the complete falls for root gaps, stretching, penetration, jitter, duplicate releases and replay after range changes. Earlier review sampled frames. Night street contrast was low and the viewer clips preceded the final mesh cache change. Listen in an actual match with `pnpm dev` and `/?play&damagePreview=1&gore=full`. Check cloth and rasp fit, distinguish soles from drops, and verify indoor, distance, Game FX and N mute behavior. Keep the viewer silent.
- [Capture commands](GORE-RELEASE.md#reproduction) overwrite the tracked files. Review the old/new clips before staging replacements and record any remaining art or mix concerns. Stop manual dev servers before Playwright uses ports 5173 and 8787.

### 5. Verify and publish the next checkpoint

Run the focused regressions first, then the workspace gates and browser checks on the final code. Use zsh or bash for brace expansion. The previous native Chrome override was temporary. Record the browser used on this pass.

```sh
pnpm exec vitest run --maxWorkers=2 \
  packages/client/src/audio/{damage-sounds,sound-bank,sound-names,spatial,chain-room}.test.ts \
  packages/client/src/{gore,pool-aging,blood-transfer,wounds,damage-events,viscera,car-glass-view}.test.ts \
  packages/client/src/ragdoll
pnpm exec tsc --noEmit --strict --skipLibCheck --module esnext --target es2023 \
  --exactOptionalPropertyTypes --noUncheckedIndexedAccess --noImplicitOverride \
  --noFallthroughCasesInSwitch --verbatimModuleSyntax --isolatedModules \
  --moduleResolution bundler --typeRoots packages/server/node_modules/@types --types node \
  --allowImportingTsExtensions perf/gore-*.ts e2e/gore.spec.ts
pnpm assets:credits
pnpm assets
pnpm typecheck
pnpm lint
pnpm test
pnpm e2e --trace off --workers=1 e2e/gore.spec.ts e2e/lobby.spec.ts e2e/audio.spec.ts
pnpm e2e --trace off
pnpm perf:client
rtk git diff --check
```

Confirm both client pairs still match at equal ticks, with no replay or cross-actor effects. Preserve Off/Reduced restrictions and normal gameplay cues. Record the tested SHA, commands, runtime, exceptions and before/after measurements in [GORE-RELEASE.md](GORE-RELEASE.md). Update this handoff with the next unresolved item. Commit the reviewed changes to `codex/gore-release`, push to #1876 and wait for `CI passed` on that SHA.

The full browser suite and `full-ci` remain outstanding. This PR changes browser and performance tests. When it is ready for review, apply the repository's `full-ci` rule and wait for `Full suite passed`. Keep `?damagePreview=1` development-only until acceptance. Remove the switch only at release while retaining the comparison viewer. **Do not merge or deploy.**
