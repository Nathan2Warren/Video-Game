# Ocean Drive hotel and Deco kit approval

Matt approved the Brooklyner, Breakwaiter, Coloni, Cardoza and the shared Deco kit on December 17, 2026. This clears [owner review 2](https://github.com/BigOleHealz/Video-Game/issues/1239) for work using the kit. Subsequent landmark reviews and performance limits still apply.

## What the owner saw

The review covered 48 local game views at [e5f7bca6f](https://github.com/BigOleHealz/Video-Game/commit/e5f7bca6f113a26c850452dae0120ea34620f565). Each hotel had three cameras including the player arrival, both Low and Medium, at 14:00 and 22:00. The [labelled kit gallery](https://github.com/BigOleHealz/Video-Game/pull/2037) has separate captures of seven groups at both times and quality settings. On a local Vite client, open [the kit](http://localhost:5173/?decokit) or [the signs at night](http://localhost:5173/?decokit=signs&quality=medium&time=22).

The photo comparisons below are from the individual facade PRs. They predate the approval captures. The game links follow the deployed build.

| Hotel | Game views | Credited references and game captures | What to look for |
| --- | --- | --- | --- |
| Brooklyner | [Day](https://goytheftauto.live/?at=brooklyner&time=14) · [Night](https://goytheftauto.live/?at=brooklyner&time=22) · [Low](https://goytheftauto.live/?at=brooklyner&quality=low) | [#1930](https://github.com/BigOleHealz/Video-Game/pull/1930) · [pool court](https://github.com/BigOleHealz/Video-Game/pull/1798) | Glass-block bar, crest and pool deck. Night lighting is estimated. |
| Breakwaiter | [Day](https://goytheftauto.live/?at=breakwaiter&time=14) · [Night](https://goytheftauto.live/?at=breakwaiter&time=22) · [Low](https://goytheftauto.live/?at=breakwaiter&quality=low) | [#1931](https://github.com/BigOleHealz/Video-Game/pull/1931) | Paired sign blades and amber tubes along the ledges. |
| Coloni | [Day](https://goytheftauto.live/?at=coloni&time=14) · [Night](https://goytheftauto.live/?at=coloni&time=22) · [Low](https://goytheftauto.live/?at=coloni&quality=low) | [#1929](https://github.com/BigOleHealz/Video-Game/pull/1929) | Three-sided blade and HOTEL canopy. |
| Cardoza | [Day](https://goytheftauto.live/?at=cardoza&time=14) · [Night](https://goytheftauto.live/?at=cardoza&time=22) · [Low](https://goytheftauto.live/?at=cardoza&quality=low) | [#1932](https://github.com/BigOleHealz/Video-Game/pull/1932) | Rounded brows and coral entrance. Night lighting is estimated. |

## Measurements

Heights in metres use the facade records and the [roof calculation](../../../../packages/shared/src/world/miami/deco-facade.ts). Each shipped outline matches the corresponding ordered vertices in `buildings.json` exactly. The Low columns give the higher of the two arrival readings for the whole scene.

| Hotel | Roof built / review control (m) | Storeys | Upper floor pitch (m) | Centroid offset (m) | Low draws | Low triangles |
| --- | --- | --- | --- | --- | --- | --- |
| Brooklyner | 20.70 / 20.53 | 4–6 | 3.05 | 4.98 | 186 | 619,261 |
| Breakwaiter | 15.73 / 15.78 and 11.33 / 11.33 | 3–4 | 3.20 | 0.93 | 198 | 628,454 |
| Coloni | 11.25 / 11.25 | 3 | 2.70 | — | 172 | 532,058 |
| Cardoza | 11.57 / 11.57 | 3 | 2.90 | — | 209 | 591,176 |

The Brooklyner retains the [December 16 position exception](../../approximations.md). Its control falls on the open pool deck. The general 3 m limit still applies elsewhere. The same register covers the facade colours, lettering, floor heights, lower volumes and newer pool deck.

All 48 views and one supplementary shot loaded 85 facades with zero reported errors and zero light-key changes. The 24 standard Low shots peaked at 222 draws and 643,434 triangles. One extra wide daytime Cardoza view reached 231 draws and 813,817 triangles, above the 800,000 reference. These short samples do not isolate the cost of an individual hotel. The review did not measure the MI3 baseline deltas, district wake time, incremental texture memory or first download. The [kit gallery build](https://github.com/BigOleHealz/Video-Game/pull/2037) compared 2,228 production outputs with its parent and found them byte-identical.

## Independent review

A fresh reviewer checked the four records, kit and collision code, 14 hotel views, seven kit views and six earlier photo comparisons before ticket closure. The silhouettes and signs were distinct. The Coloni's two upper blue strips sit behind the projecting ledges and disappear from the street-facing night camera on both tiers. The Breakwaiter blade appears dimmer than the reference. The reviewer could not confirm a DJ in the Brooklyner frames. The pool party is tracked separately in [#1320](https://github.com/BigOleHealz/Video-Game/issues/1320). These observations leave the approved artwork and the performance targets unchanged.
