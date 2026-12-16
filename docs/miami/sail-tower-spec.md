# Miami River sail tower

**Design for review · 15 December 2026 · [main at 83867a3](https://github.com/BigOleHealz/Video-Game/tree/83867a3d9762a2e16a15392a85962018a83805b3)**

Build one recognizable waterfront residence at 300 Biscayne Boulevard Way. From Brickell, the skyline should show a long sweep up the right side, an open terrace cut into the left, a dark diagonal over it and three short setbacks at the top. From the quay, the white balconies should move in and out over the glass as the player walks. From the bay, the building should look surprisingly narrow.

**Acceptance comes from the game.** This sheet sets the shape to aim for. The owner reviews the finished views before merging. The full street address and real building name are research metadata. Use only generic text in play, with no brand name, wings, logo or branded map entry.

![Proposed river elevation and lower, terrace and crown plans](sail-tower-profile.svg)

## 1. What the photographs decide

| Reference | Use it to judge |
| --- | --- |
| [Phillip Pessar, looking up, 17 Oct 2023](https://commons.wikimedia.org/wiki/File:Aston_Martin_Residences_Construction_-_Downtown_Miami_FL,_Oct_2023_-_1.jpg) | The white slab is thin, even from below. Balcony depth varies between vertical dividers. The dark rim projects beyond the rounded end. |
| [Pessar, opposite bank, 17 Oct 2023](https://commons.wikimedia.org/wiki/File:Aston_Martin_Residences_Construction_-_Downtown_Miami_FL,_Oct_2023_-_2.jpg) | A glazed lobby, white balcony stack and narrow dark screen break up the river base. The frame above the terrace encloses visible, light soffits. |
| [Pessar, river view, 31 Dec 2023](https://commons.wikimedia.org/wiki/File:Aston_Martin_Residences_Downtown_Miami_31_December_2023.jpg) | Best long view of the east curve, depth of the west cut, short upper ledge and small round roof feature. Use this to avoid fitting the whole silhouette to a steep upward photo. |
| [Bay side, oblique view looking upriver](https://charlestonbeachlifehomes.com/properties/aston-martin-residences-4101) · [specific image](https://media-production.lp-cdn.com/cdn-cgi/image/format%3Dauto%2Cquality%3D85%2Cfit%3Dscale-down%2Cwidth%3D1280/https%3A/media-production.lp-cdn.com/media/vgkeuvmzajohktb2oipe) | The narrow nose has a continuous rounded return. This is an east/southeast angle inferred from the river and bridge. The camera bearing is approximate. |
| [PROFILEmiami aerial, May 2024](https://profilemiamire.com/miamirealestate/2024/5/10/aston-martin-residences-receives-tco-in-downtown-miami) · [specific image](https://images.squarespace-cdn.com/content/v1/57916842bebafb827652722c/1572a9c3-0d98-4f48-a3cc-5a66654e0463/_11164987.jpg) | The dark diagonal turns across the top like a frame. There are glazed rooms and open balconies inside it. The pool deck occupies the broad end. A slender canopy sits over the rounded cap. |
| [Engineering News-Record, site aerial](https://www.enr.com/articles/58273-best-residential-hospitality-aston-martin-residences) | Cross-check the long river face and arrangement of the screen, deck and crown. Ignore construction equipment. |

The [April 2024 opening announcement](https://media.astonmartin.com/official-opening-of-aston-martin-residences-miami-marks-completion-of-the-ultra-luxury-brands-first-real-estate-project/?lang=eng) describes a 66-storey building and a pool on floor 55. It does not establish exact setback dimensions. Use the three Pessar images under [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/) for comparisons, with photographer, file link, licence and crop/resize notes. The other photos are for visual study only. Keep all reference files and comparison images outside Git.

## 2. Decisions and dimensions

**D1. Preserve the site and building identity.** Replace the generic shaft on `dt-w995059087` in packet-local Downtown tile `[-22,1]`. In [the source table](../../assets/miami/tower-table.json) this is one `chamfer-slab` prism with a ribbon skin, 1.5 m balcony depth and a 6.8 m lobby. Keep the building ID, owner tile, lobby, existing canopy number 300 and `nameRule: brand` with `gameName: null`. The key `aston-martin-residences` stays internal. No new map pin.

**D2. Use the existing height and floor grid.** All heights below are metres above `miamiBaseY`. The published 250.19 m rounds to the blockout's **250.2 m**, including the roof feature. Disregard the construction-era LiDAR height. The footprint lists 66 levels and the facade source lists 67. Leave the whole-building count to the generator. A hand-authored `shaft.floors: 65` would be interpreted as the count for the entire building.

Use **65 shaft intervals**. Boundary `k` is `6.8 + k × 3.7446` for 0 through 64. Snap boundary 65 to 250.2 to remove the 1 mm rounding difference. The pool deck is boundary 54, **209.0084 m**, with 11 intervals above it. This is a modeling choice for the published floor 55. Never add the lobby height twice.

**D3. Treat the upper diagonal as a narrow frame.** A solid black wall would hide the balcony openings visible from the river and air. Give the terrace a dark rim around its exposed western perimeter, two thin sloping returns and a short connecting brow at boundary 62. Keep glass, white balconies and visible space between them. Step back the last three levels and finish with a small pale oval canopy inside the roof limit.

**D4. Shape each floor from the same wedge.** Read the actual decoded outer ring, roughly 110 m long and 48 m wide at the west. Derive its principal axis using samples evenly spaced by perimeter length. Compare average widths near both ends to orient it. This avoids giving all the closely spaced vertices at the narrow nose extra weight. Define `u = 0` at the broad west support and `u = 1` at the narrow east support. Sample both sides independently, so the angled river edge survives.

The following are **initial photo estimates**, expressed as shares of the long axis before glazing inset and end rounding. They can move in response to matched game views. Heights and the floor grid stay fixed.

| Boundary | West limit | East limit | Architectural cue |
| --- | ---: | ---: | --- |
| 0 | 0.00 | 1.00 | Lobby roof |
| 32 | 0.00 | 0.97 | Nearly upright lower half |
| 44 | 0.00 | 0.94 | Curve starts to tighten |
| 54, below | 0.00 | 0.90 | Full terrace slab |
| 54, above | 0.44 | 0.90 | Open west deck |
| 59 | 0.38 | 0.85 | Frame leans west over the deck |
| 62, below | 0.34 | 0.79 | Dark brow |
| 62, above | 0.39 | 0.76 | First inset |
| 63 | 0.41 | 0.72 | Second inset |
| 64 | 0.43 | 0.68 | Third inset |
| 65 | 0.44 | 0.64 | Rounded summit |

Interpolate linearly up to the brow. Above it, keep the plate at 62 above for one interval, then step in at 63 and again at 64. Use the 65 outline for the inset rooftop feature, with its top flush at 250.2 m. At a split, end the lower volume on the “below” outline and start the next on “above”. Expose the horizontal difference as a terrace. Never interpolate across the jump or let a wall span the void. Round both ends against the available width and length. Limit the bow of the long sides to the space inside the measured outline. Keep glass inside that outline, including edges between samples. Allow only the specified balcony and trim projections outside.

**D5. Spend close-up detail on the white ribbons.** Start with cool silver-blue glass (`#698998`, reflected highlights toward `#8bafbf`), white edges (`#e6ebeb`), glass rails, 0.24 m slab edges and 1.8 m mean depth. Start with a 9 m wave and **1.2 m peak-to-trough** movement. Vary depth from 1.2 to 2.4 m along the long axis, anchored to the building so crests stack vertically. Ease to a smooth wrap at the ends. Keep every floor level. Use thin divider lines at the wave boundaries. Add physical dividers only if the near comparisons need them and the budget holds.

Start the exposed rim at 3.5 m thick and up to 4 m beyond the west balconies, charcoal `#2f3438`. Taper its ends into the upper returns without intersecting faces. Start the frame trim at 0.6 m, `#3a4046`. Keep the terrace readable from above with a pale deck and a shallow pool-coloured inset. Suggest the lower dark screen on part of the river frontage over the first eight intervals using existing solid faces. Keep the eastern balconies continuous. Night uses the existing scattered warm residential windows. Keep the frame dark. Do not add a coloured light program.

## 3. Implementation contract

**D6. One authored profile drives rendering and collision.** The current [tower table](../../packages/shared/src/world/miami/tower-table.ts) arrives by district. Server collision and client prediction need the shape even when no district table has loaded. Use a small generated copy of only the resolved geometric inputs in the existing lazy Miami code. Never embed the whole district table or wait for a visual fetch to enable collision.

| Owner or path | Change allowed in this PR |
| --- | --- |
| `assets/miami/towers/aston-martin-residences.json` | The only new hand record. Use `frame: packet-local`, `type: sail`, residential ribbon with glass rail and the values above. Source each override. Use `photo` for observed traits and `estimated` for inferred dimensions, with references and notes. |
| [tower-record.ts](../../packages/shared/src/world/miami/tower-record.ts) | Add optional `ShaftSpec.loft` as `Sourced<SailLoft>`, accept `loft` in `SHAFT_KEYS` and validate in `checkTowerRecord` and `checkTowerEntry`. Resolve to optional `TowerShaft.loft` plus `loftProvenance` without changing the existing provenance string. Keep source notes in the hand record. |
| [towers.ts](../../tools/miami/src/towers.ts) | One conditional pass-through in `resolveShafts`. Retain the original prism index and original per-edge face string for takeover and validation. Keep all classification and fallback rules intact. |
| New `tools/miami/src/sail-profile.ts` | After tower generation, extract the one resolved ID, grid, depth and geometric parameters into `packages/shared/src/world/miami/sail-profile-data.ts`. Omit colours, notes and names. Test exact regeneration from the row. This file is automatically covered by the Miami data hash. |
| New `packages/shared/src/world/miami/sail-profile.ts` | Pure deterministic sampler for the axis, rings, discontinuities and major trim. Append exports for the sampler and generated inputs to lazy `towers-entry.ts`. The far view uses both via `@game/shared/miami-towers`. The detailed view samples its district row. Physics and destruction import both modules directly. Never import client code or a renderer from shared code. |
| New `packages/client/src/miami/sail-loft.ts` | Pure adapter from sampled plates to `ShaftPrism[]`. Import kit types only. Build one prism per floor plus the narrow trim, brow and deck pieces. Generate face letters afresh for these rings. |
| [shaft-kit.ts](../../packages/client/src/miami/shaft-kit.ts) | Small opt-in hooks only, in a separate commit with their tests. Keep `shaft-view.ts` and `podium-view.ts` unchanged unless a tested additive hook is necessary. Claude owns the kit. |
| [blockout-physics.ts](../../packages/shared/src/world/miami/blockout-physics.ts), [poly-source.ts](../../packages/shared/src/world/miami/poly-source.ts), [miami-far.ts](../../packages/client/src/miami/miami-far.ts) | Narrow this-building-only adapters for the standing collider, destruction shape and distant silhouette. Keep sampling and mesh generation in new sail modules. These proposed additions close gaps in a client-only loft. See D7 and D8. |

**Field rules.** Store the D4 rows as ordered `{k, west, east}` values, with `side` set to `below` or `above` only at paired breaks. Derive the deck and brow heights from those breaks. Store end roundness as fractions of local half-width, glass inset and bow in metres, `wave` pitch and peak-to-trough in metres, and rim and frame dimensions and colours. Start roundness at 1, inset at mean depth and maximum bow at 3 m. No world points, plan vertices or second list of independent heights.

Reject malformed sources, unknown keys, non-finite dimensions, invalid hex colours, nonpositive pitch, nonpositive minimum balcony depth, depths over 3 m, roundness outside [0,1], missing endpoints, unordered or unpaired breaks, shares outside [0,1], west ≥ east, eastward tip reversals and unsupported multi-prism or holed inputs. Check the resolved grid in the entry validator and the actual footprint in the new projection generator. Fail generation on a missing or duplicate target. Other shafts must resolve byte-for-byte as before. In [towers.test.ts](../../tools/miami/src/towers.test.ts) preserve the existing exact provenance assertion for the other records and assert the precise new photo-sourced fields for this row. The baseline assumes no photos were used.

**Kit hooks.** Branch only when `loft` is present. Join corresponding vertices with `topRing` within each continuous span. Require matching count, ordering and winding. Use a separate flat plate for each crown step. Close exposed roofs and undersides at setbacks, with no coincident surface over the deck. Internal joins must show no cracks from above or below.

- Keep the shader's existing floor datum and `fitPitch`. Give ordinary storeys the tower roof in `look2.w` so they do not each acquire a 1.1 m parapet.
- Give each interior boundary one slab owner, the floor starting there. Override `slabLevels` for those prisms because the ordinary foot and roof clearances consume a whole floor. Let the custom deck and brow own the exposed parts of their boundaries. No duplicate slabs or rails across openings.
- Sample one depth per vertex for both adjoining edges in `outer()` and the painted ribbon depth. Keep mitres bounded at the nose. Generate `F` for exposed balcony runs including short curved segments, `P` for flat glazing and `S` for solids. Ensure `shaftHasDetail` admits the loft. Apply solid colour overrides to walls, cap and underside and omit solids from balcony detail.
- Use the existing `PodiumView` takeover. Keep the old massing until the entire shaft is built. A build failure rolls back the batch and is a failed acceptance check. Preserve tile ownership, cut and rebuild runs, shader warm-up, `withSyncPipelines` for bakes and `releaseClone()` for dropped clones.

**D7. Empty air must stay flyable.** Replace this prism's full extrusion in the shared tile mesh. Keep the lobby solid through 6.8 m. Use a simplified closed shell from the same continuous spans, with terrace, projecting rim, frame, brow and roof. Keep the notch open, with no triangles bridging across it. Use the glass envelope for the continuous walls. Include slab overhangs at their actual elevations where landable. Never fill a whole storey to the outer rail. Ignore thin rails and dividers. Share the same shape between server and prediction. Build once per decode and reuse with the current tile origin and ground offset.

Budget the real triangle count and bounds in `partsOf` and the test mesh path. Respect the current 200-triangle part target and 128-part tile limit. If needed, split the shell into contiguous batches for the same building. Keep exclusion, handover, unload and restoration working for all batches. Test exclusion in the middle of a multi-batch build. Derive a small stepped set of prisms for both `PolySource.prisms` and `fracture` from these same breaks so destruction cannot bring back a rectangular upper block. Preserve existing chunk limits and deterministic IDs. No per-tick loft generation or extra network state.

**D8. Check three distances.** Inside 240 m on Low or 400 m on Medium, use real balcony detail. Detail unloads another 45 m beyond the range, measured from the tile’s shaft bounds. Outside that range the tile skin must still carry the sail, frame, rim and cap. Past the far plane (720 m Low, 1,280 m Medium), `miami-far.ts` currently draws a rectangle per prism. Replace just this rectangle with a coarsely sampled wedge, notch, dark edge and crown in the same far batch. Reuse the existing haze, clipping and culling. Sweep across both transitions to catch a temporary box, double outline or flash. A general skyline rewrite is out of scope.

## 4. Build order and proof

1. **Baseline.** In the isolated `miami-sail-tower` worktree, recheck `origin/main`, open Miami PRs, the kit interfaces and GitHub workflow status. Use Node 22 and pnpm 10.28. Check the site in the unmodified game and record the same cameras and perf counts to compare later. Keep references outside Git.
2. **Data and geometry.** Add the hand record, validation, sampler and pure loft tests. Use the real ring and synthetic reversed, translated, rotated and degenerate cases. Check broad-end orientation, 65 intervals, positive area, no crossings, containment, monotone east retreat, correct two-sided splits and a valid final cap. Reject bad data at generation. The result must be deterministic.
3. **Regenerate in order.** Repeat this step after each data change. Run `pnpm --filter @game/miami towers`, check that only the intended row changes, then `pnpm --filter @game/miami exec tsx src/sail-profile.ts` for the derived geometry. Run `pnpm miami:hash`, restart this worktree's dev server, then run `pnpm assets` for the district tables before opening the game. Never hand-edit generated files. Verify the district tile round-trips, including the profile, and the client and server hashes agree.
4. **Kit integration.** Isolate the additive hooks and `shaft-kit.test.ts` coverage in one commit. Assert one slab per intended level, one roof parapet, joined corners, no decoration on solids, aligned near and painted bands, no partial batch on failure and unchanged ordinary towers. Verify sign, map, player labels and `?at=list` stay brand-free. Verify that the lobby meets the shaft and the custom mesh leaves with its tile.
5. **Collision and skyline.** Compare server and prediction meshes in the same frame. Probe through the empty west notch just above the pool and the vacated east tip at several heights. Hit the actual walls, terrace and roof from both directions. For the proposed acceptance test, raycast a 0.5 m grid across the major surfaces at the deck, under the frame and along the upper curve. Compare with the rendered geometry in world metres. Require no false obstruction in open air and hits within 0.3 m of the corresponding solid, excluding decorative rails and dividers. Include a real flight through both cleared volumes, a cut, unload, reload and restoration. Check both visual distance transitions. A rectangular collider left standing in empty air blocks acceptance.
6. **Run the gates.** Use `pnpm exec vitest run <paths>` for focused files. Cover new modules, `tools/miami/src/{towers,data-hash,place-list}.test.ts`, `tools/assets/src/miami/tables.test.ts`, shared blockout and polygon tests, and client shaft kit, shaft view, podium, tower source, far view, district and entry-chunk tests. Run `pnpm typecheck`, `pnpm lint`, `pnpm test`, server perf and the built-client Miami perf and district fetch checks. Never raise caps or weaken tests.

### Budgets that must hold

| Check | Limit |
| --- | --- |
| [Shaft view](../../packages/client/src/miami/shaft-view.test.ts) | Skin plus detail under 60,000 triangles on Low and 150,000 on Medium for this shaft. All Miami shaft skins together under 60,000. One skin mesh and at most one nearby detail mesh per tile. |
| [Far view](../../packages/client/src/miami/miami-far.test.ts) | Whole far layer under 120,000 triangles, using the existing batches. |
| [Low real Miami views](../../perf/slice.spec.ts) | Under 800,000 triangles and 270 draws **at each** of four headings at both Ocean Drive and Brickell Avenue. Report the tower cameras separately so the cost is visible. Preserve all other tier limits. |
| [Entry chunk](../../packages/client/src/miami/entry-chunk.test.ts) and [district tables](../../tools/assets/src/miami/tables.test.ts) | Miami entry share at most 70,000 source bytes. Combined district tower tables at most 120,000 bytes. No new cross-district request. |
| Rendering and simulation | Keep seven skin vertex buffers and four detail buffers, no new lights, `__game.lightKeyChanges === 0`, no resource drift after repeated visits. Compare server tick and tile build measurements with the same baseline. No added steady-state tick work. |

Start with roughly 55 vertices per outline. For 65 simple closed plates that implies about 10,600 skin triangles before trim and roughly 14,100 detail triangles for four triangles per edge on 64 full balcony levels. These are planning estimates. Measure the built indices, including caps, returns and trim. If costs run high, simplify straight edge runs and optional dividers first. Preserve the profile, dark frame, terrace and continuous bands.

## 5. Owner review

**Route.** [River Mouth Marina](https://goytheftauto.live/?at=river-mouth-marina) starts on the southwest quay. Its [generated row](../../packages/shared/src/world/miami/place-list-data.ts) looks toward the water. Derive the alternative using `miamiToWorld` and `yawTowards` from the same stand point `(-5705.3, 518.1)` toward `(-5656.9, 477.76)`. The [candidate tower-facing link](https://goytheftauto.live/?at=-1205.3,-7669.9,-0.87598) uses the current world frame. Verify fresh join, dry footing, direction and visibility against the branch before including the link in the PR. If obstructed, move the review camera along the open quay and recompute the link. Preserve the marina spawn. The live hostname shows the deployed build until release.

**Evidence.** Use a cloud headless browser running the real client and server from the same candidate commit. Never capture on the owner's machine. Use [shaft-shots.mjs](../../tools/miami/shaft-shots.mjs) for repeatable cameras. Its `--camera` takes packet-local x and z, while `?at=x,z,yaw` takes world values. Specify `--out` because the script defaults to the kit directory. For normal controls in headless mode, use `__game.press`, `__game.self` and `__game.setYaw` without pointer lock. Run one Medium page at a time. Wait for Miami, the tile takeover and shader warm-up. Discard the first frame. Verify the tower is present, and record the camera, viewport, tier, renderer, time, build SHA, draw calls and triangles. Keep the normal player arrival separate from positioned cameras.

| Camera | Captures | Inspect |
| --- | --- | --- |
| Quay looking up, inside detail range | Low and Medium, each at `&time=14` and `&time=22` | Wavy soffits, dividers, glass, shadow beneath rim, lobby join |
| Bay looking upriver, outside detail but inside both far planes | Same four combinations, aim for 500–650 m, verify detail is absent | Narrow rounded nose, receding tip, intact frame, steady distant bands |
| Brickell across the river | Medium day, whole tower | Match the two river photographs and check the cut, brow and cap |
| Oblique aerial from the west | Medium day | Pool terrace, west return, crown and no holes |
| Phone portrait, 390 × 844 CSS px | Low day, full river view | Readable silhouette with normal HUD and no brand text |
| Beyond the far plane | Low day, then sweep inward | Recognizable outline in the far batch and a clean transition |

Save originals, camera settings and `compare-*.png` sheets in `/mnt/project-files/miami-island/aston-martin/` on the cloud host. Place the two October photos next to matched captures. Add the December overview and link the aerial and bay references. Include the comparisons, tier-by-tier budget results, verified `https://goytheftauto.live/?at=...` link, test outcomes and any approximations in the PR. Label every unverified item. Missing views or a collision mismatch keep the PR in draft.

## 6. Scope and open threads

- **Ownership.** One branch, one PR. Once implementation starts, push WIP about every 30 minutes. Use “kit hook” in the title. Leave Freedom Tower, other hand records, kit classification, crossings, ground, frame, waterfront, residency, marinas, Bayfront, Bayside and the airport island untouched. No shader retune or second takeover. Leave `heroes.ts`, `hero-list.ts`, `places.ts`, `registry.ts`, `tables.ts` and `miami-view.ts` alone. Other hot files are append-only, with `data-hash.ts` regenerated only. Append the estimates, source notes and measured collider error to `docs/miami/approximations.md`.
- **Small parts.** No external assets required. If a close CC0 or CC BY part saves work, record its source and licence in `CREDITS.md`, run `pnpm assets:credits` and use the manifest ID. No interiors, pool gameplay, furniture set, custom light system or structural podium rebuild. The simplified base and empty terrace save geometry. Revisit furnishings or screen detail only if the matched views look bare and measurements leave room. No new schema is needed for those details.
- **Open threads for the implementer.** Before visual sign-off, tune the estimated shares against the three river angles and the aerial. The north side is less well documented. Use continuous glazing there unless a clearer view shows a different treatment. Validate the generated shared profile, collider simplification and far batch against current main before treating this design as feasible within budget. If a shared interface has changed under parallel work, coordinate with the kit owner instead of expanding the refactor.
- **Landing.** CI and Full suite were active at spec time. Recheck before opening the draft. If unavailable, publish local command tails and cloud perf numbers and disclose the missing CI. Keep required checks in force. Rebase on current main, review the full diff for parallel changes, regenerate again and refresh evidence on the final head. Once the PR is ready, apply `full-ci` if the change touches prediction, tick paths, performance budgets, test infrastructure or CI. Wait for `CI passed` and the required suite. The owner reviews the screenshots and merges. **No agent merge or deployment.**
