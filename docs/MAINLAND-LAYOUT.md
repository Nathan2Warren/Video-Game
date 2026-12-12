# Keep the original mainland alongside real Miami

Decision record for [#1178](https://github.com/BigOleHealz/Video-Game/issues/1178), checked against `a113638d` on 2026-12-12.

**Keep the hand-built mainland.** The [owner's brief](MIAMI-ISLAND.md#1-what-the-owner-asked-for) calls for a separate 1:1 Brickell and Downtown. That area now sits [north of the original map](MIAMI-ISLAND.md#3-where-it-goes-north-of-the-original-map-lined-up-above-the-barrier-island). Players can explore the real street layout there while the existing city keeps its short trips, landmarks and missions. The tradeoff is that the default spawn still gives a fictional impression of Brickell. Any rebuild needs a new owner decision.

## Options

The two rebuild options assume OpenStreetMap geometry only, no Google data, and the game's existing art style. Costs compare the work on the original city, excluding the separate [Miami project](miami/ARCHITECTURE.md).

| Option | Benefit | Cost and risk |
| --- | --- | --- |
| Keep the original grid | Preserves every current route and meeting point. | No migration. Players need a clear distinction between the original city and real Miami when choosing a destination. |
| Replace selected blocks | Adds recognizable places close to spawn. | Refit each frontage, interior and collision shape. Keeping the grid limits fidelity. Moving even one intersection also changes adjacent lanes, crossings and routes. |
| Replace the entire mainland | Gives the default city a continuous real street plan. | Highest cost. The existing `Road` type in `world/block.ts` accepts only north–south and east–west segments. Curves and diagonals need different routing and placement logic. Every connection and activity below needs retesting. |

## What depends on the grid

Paths start at `packages/shared/src/` unless marked `client/` or `server/`, which refer to those packages' `src/` directories. The standalone `MAINLAND` in `world/mainland.ts` spans 119 × 136 m. Its three avenues and four streets generate 44 lanes and 76 sidewalk nodes. The game joins this grid to the rest of `CITY` in `world/city.ts`.

| System | What a replacement must preserve or relocate |
| --- | --- |
| Connections | Avenue 0 continues across Harbor Key to Lantern Point. Avenue 32 meets the Isla Larga highway at z = −9 and the Mudshark Tunnel at z = 61 (`world/airport-interchange.ts`, `world/mudshark-tunnel.ts`). Check both directions at each join. |
| Traffic, pedestrians and police | `world/lanes.ts` and `world/sidewalks.ts` derive separate graphs from `layout.roads`. `server/traffic.ts` selects reachable spawn lanes, including for patrols. `server/pursuit.ts` calls those patrols and checks street axes at junctions. `server/pedestrians.ts` needs connected homes and errands. |
| Map and starts | `world/map.ts` supplies `mapRoadGraph` and `mapPois` to `client/map-ui.ts` for the map and minimap. Recheck the background in `client/map-bake.ts`, named `PLACES` and coordinate links in `world/places.ts`. Keep the eight staggered starts in `server/room.ts` clear from (6.5, 36) through (6.5, 44.4), and check the parked car at (2.5, 46). |
| Bank and truck | The heist branch is `bank` on Harbor Key (`bank/sites.ts`, `bank/geometry.ts`), distinct from the mainland's `biscayne-tower`. Keep the door accessible and check that `server/armored-truck.ts` can route between all four `TRUCK_STOPS` in `armored-truck.ts` and back to the bank. |
| Casino and races | Streets 27 and 61 reach the Palma de Sal quay at x = −76. Check the forecourt, door and return point (`world/resort.ts`, `casino/geometry.ts`). Harbor Loop's nine fixed waypoints trace the mainland's outer streets. Bay Dash uses the water beside the causeway (`world/races.ts`). |
| Buildings and props | Fourteen of 15 mainland footprints are destructible. `destruction.ts` assigns core chunk IDs in building order, so a changed footprint can shift later IDs. Compare client and server tables. Check the named entrances in `world/club-lucero.ts` and `towers/geometry.ts`, lamp and furniture positions in `props.ts`, and the car and café used by `server/warmup.ts`. |

If the decision changes, compare the same spawn, bay and airborne views before and after. [The Low budget](../perf/slice.spec.ts) requires fewer than 300 draws and 800,000 triangles at spawn, including the separate triangle check with capped traffic. [The planning target](PLAN.md#budgets) is under 270 draws at spawn to leave room for future changes. A replacement would need fresh measurements against those limits.
