# Human and zombie damage effects · implementation handoff

**Start with Phase 0A.** Give the next coding agent the assignment below. The [full specification](GORE.md) defines behavior, art direction and performance limits. This handoff splits Phase 0 into two reviewable changes.

## Copy into the implementation chat

> Implement Phase 0A of the human and zombie damage overhaul in BigOleHealz/Video-Game. Read [the handoff](https://github.com/BigOleHealz/Video-Game/blob/codex/gore-spec/docs/GORE-HANDOFF.md) and [the design](https://github.com/BigOleHealz/Video-Game/blob/9b3136d2bed6c51ae336848b3fd20cdfce75222f/docs/GORE.md) first. Start from current `origin/main` in a new worktree on `codex/gore-settings`. Capture the current behavior, write failing regression tests, implement the four-level home setting and consistent client effect filtering, then verify with real browser clients. Preserve normal motion, glass damage, HUD feedback and multiplayer rules. Open a draft implementation PR with evidence, check CI and report the next step. Keep gameplay code out of #1829. Leave merging and deployment for a separate request.

## Starting point

On 13 December 2026, [PR #1829](https://github.com/BigOleHealz/Video-Game/pull/1829) was a documentation draft. The design at `9b3136d2` was based on `ef8bcfb2`. At that baseline, the game already had bone-attached wounds, pooling, wall runs, physical falls, infected poses and detached parts. The proposed overhaul has no implementation in that draft.

The eventual visual target is an injury that stays on the same actor through motion, collapse and ground contact. Humans and infected should move and bleed differently. **Visible organ spillage is part of the requested scope.** [Section 5E](GORE.md#e-organ-exposure-and-spillage) specifies connected spillage in Full, more extensive motion and a limited partial release in Extreme, with no organ effects in Off or Reduced. Build it in Phase 3b once attachment and motion work on a representative pair.

## Set up without waiting for the docs to merge

Run from the existing repository. Inspect dirty files and worktrees first. Leave existing work in place. If the feature already has a branch or PR, inspect that work before creating another. The commands below assume a fresh start in the Codex desktop workspace.

```sh
rtk git status -sb
rtk git worktree list
rtk git fetch origin main --no-tags
rtk git branch -a --list '*gore*'
rtk git worktree add --no-track -b codex/gore-settings /Users/bigolehealz/.codex/worktrees/gore-settings/goy-theft-auto origin/main
cd /Users/bigolehealz/.codex/worktrees/gore-settings/goy-theft-auto
rtk git log -1 --oneline
node --version
pnpm --version
pnpm install --frozen-lockfile
pnpm assets
```

Attach the new worktree to the implementation chat. Use Node 22 and pnpm 10.28.0. Follow the repository and workspace instructions. If `docs/GORE.md` is absent, read the linked design or fetch the draft for reference with `git fetch origin refs/pull/1829/head` followed by `git show FETCH_HEAD:docs/GORE.md`. Keep the implementation diff based on current main. Check for intervening changes to the files below. Do not merge main into the feature branch.

## Phase 0A · First PR

### 1. Capture a baseline and reproduce the gaps

Before editing, record base SHA, browser, renderer, graphics tier, resolution, camera and scene. Save matched captures of home settings, a pedestrian, an infected character and a vehicle cabin. Include the Off case even if it exposes a defect. Record idle and contact-scene draw counts and frame times where available. Keep the same fixtures for the candidate. Label any unavailable measurement.

Start with [gore.test.ts](../packages/client/src/gore.test.ts) and [car-glass-view.test.ts](../packages/client/src/car-glass-view.test.ts). Add regression cases for a seated impact and a torn windscreen in Off and Reduced. Assert zero blood marks **and** preserved ordinary glass damage. Keep the existing Full fixtures as positive controls. Run the targeted tests before the fix and capture which assertions fail.

### 2. Establish one content policy

- Extend [gore.ts](../packages/client/src/gore.ts) to support Off, Reduced, Full and Extreme. Resolve the content capabilities once per world after graphics quality resolves. Include the effective setting, source of the choice and the permissions used by the emitters. Keep selection and storage logic testable without a renderer. Preserve existing imports if extracting a small pure helper.
- Add a labeled selector and short descriptions beside Graphics in [home.ts](../packages/client/src/home.ts). Precedence runs from valid URL override to current in-memory choice to stored `gore` to Full. Ignore invalid values. Lock and explain a valid override without saving it. Carry a change through room entry and return home when storage throws. Apply changes on the next world creation. Check touch and keyboard.
- Keep legacy three-level effects on their existing Full path when Extreme is selected. In this PR Extreme can look identical to Full. Label unfinished detail honestly. Follow [§3](GORE.md#3-settings-and-effect-ownership) for content and [§7](GORE.md#7-performance-and-assets) for graphics limits. Never let a graphics tier or a development flag raise the player's content setting.

### 3. Route the existing producers

Paths below are under [client source](../packages/client/src/). Search by symbol because line numbers will move.

| Start here | What to change and preserve |
| --- | --- |
| `main.ts` around `resolveQuality`, `new CarGlassView` and `loadGoreSetting` | The glass view is currently constructed before the setting is read. Resolve the policy earlier so every producer receives it at construction. Replace literal Full comparisons that would silently disable features in Extreme. |
| `car-glass-view.ts` around `sync`, `cabinSpatter`, `tear`, `addMark` | Guard blood writes including windscreen rim and trim. Keep glass tracing, cracks, torn glass, shards and sounds. Test the `seatedShot` diagnostic too. |
| `main.ts` around `shot.seated`, `drivers.push`, `drivers.behead` | Preserve driver motion in all settings. Gate spray and graphic cuts separately. Suppress street stains below a seated occupant. A seated target of zero belongs to the traffic driver path. |
| `pedestrians-view.ts`, `infected.ts`, `zombie-hits.ts` | Preserve crawl motion, specialist cues and hit flashes. Filter graphic skin layers and leg removal. A healthy Mire crawls intact. Keep the role-aware behavior in [§5C](GORE.md#c-progressive-infected-appearance) for the later infected work. |
| `main.ts` around `new Wounds`, `new Dismember`, `new Gibs`, crush, fall and animal effects | Apply the same policy to legacy and diagnostic paths. Preserve ordinary falls and non-graphic feedback. Keep debug hooks subject to the same permissions as live events. |

Keep this change client-only. Avoid adding assets, reworking the snapshot loop, changing movement or introducing new gameplay rules in 0A. The development preview flag belongs with the replacement event path in 0B. The policy applies on both paths.

### 4. Prove the behavior

Test all four settings against Low, Medium and High in a table-driven unit test. Cover invalid or blocked storage, launch overrides and the default. Verify one actual Auto resolution. Use [lobby.spec.ts](../e2e/lobby.spec.ts) and [zombies.spec.ts](../e2e/zombies.spec.ts) for browser setup. Add `e2e/gore.spec.ts` for the following checks.

| Case | Passing result |
| --- | --- |
| Off and Full, two browser contexts in the same room | Both observe the same confirmed event, health and movement at a matching server tick. Only Full shows graphic marks. Glass damage and ordinary reactions remain visible in both. |
| Reduced | Brief spray and ground marks within existing caps. No wound attachments, anatomical cuts, cabin blood, wall runs or transfer. |
| Full and Extreme | Existing Full effects remain present in both. Extreme is explicit and does not change another client's choice. No new organs or materials are expected in 0A. |
| Leave, rejoin, reload | No marks or pending effects follow a reused model. A saved choice survives reload. An unsaved choice with blocked storage survives same-page room entry. A URL override leaves storage unchanged. |

Use `__game.gore`, `wounds`, `woundsOn`, `dismember` and `severed` for observations. Local `goreHit` and `seatedShot` fixtures help reproduce visuals. They cannot prove multiplayer parity. For that check use a real room event. If needed add a read-only diagnostic count for cabin blood. Avoid production-only test bypasses.

Run these checks in the implementation worktree. [Playwright](../playwright.config.ts) can reuse existing servers on ports 5173 and 8787, so verify they belong to this checkout or let the test runner start them.

```sh
pnpm test -- packages/client/src/gore.test.ts packages/client/src/car-glass-view.test.ts
pnpm typecheck
pnpm lint
pnpm test
pnpm e2e --trace off e2e/gore.spec.ts e2e/lobby.spec.ts
pnpm perf:client
git diff --check
```

**0A checkpoint.** Open a draft PR against main linking #1829. Include the before/after captures, 12-case results, two-client evidence, measured deltas, changed files, test outcomes and any missing coverage. Wait for `CI passed`. Apply the repository's `full-ci` rule once ready if changes touch test infrastructure, performance budgets or another covered area. Report head SHA and PR URL. Keep the documentation-only deployment skip marker off implementation commits.

## Next PR and remaining work

**0B · Event intake and cleanup.** Build on the accepted 0A changes. Follow [§4](GORE.md#4-from-snapshot-to-visible-injury) for event identity, ordering, body lifetimes and receiver ownership. Add the development-only `?damagePreview=1` path. Use exactly one path per event. No duplicate spray, sound or attachments when switching paths.

- Deduplicate by connection, tick and original event index. Keep raw events intact for game feedback. Replace shooter/target-wide suppression with consumed indices so an unrelated region in the same group survives.
- Reject unknown targets. Test the initial snapshot, reconnect, delayed rigs, a cut during a pending attachment, corpse contacts, same-life model swaps, respawn and teardown. Never transfer one actor's marks to another.
- Coordinate `ragdolls.onReset` cleanup, use stable wound IDs and define receiver lifetime before adding geometry. Record a side-by-side preview comparison and resource counts after repeated room changes.

| Milestone | Review evidence |
| --- | --- |
| 1–2 · Wounds and motion | Match a human and infected actor in the same outfit. Show that a stain stays attached through a fall at play distance and 2 m. Repeat muted in daylight and side lighting. |
| 3a–3b · Infected and organs | Check an untouched Mire and a converted civilian. Demonstrate attached spillage, ground contact, sleep and at most one Extreme release per life. Orbit out and back without replay or duplication. |
| 4–5 · Transfer and aging | Show footprints, wheel tracks, interrupted smears, moving surfaces, water and overlapping deposits. Check expiry under a still body. Rain requires the future weather input described in §9. |
| 6 · Sound and release | Run the [acceptance suite](GORE.md#8-build-order-and-acceptance), including matched WebGPU and WebGL2 captures, 32 infected, resource caps and 30-minute churn. Remove the temporary preview switch after acceptance. |

At each checkpoint identify the next unverified exit criterion. Preserve the visual reviews for the representative pair before expanding across the cast.
