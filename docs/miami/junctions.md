# Miami junction controls (#1500)

The shared `@game/shared/miami-roads` module serves the lazy client view and the server. The v2 road table adds control rows, two lists of inbound lanes per junction, signed lane rules and a small list of gate stations. They share the road asset and its hash. The road network owns its gate lookup. Drop references to it and to driver approaches on sleep. No packet changes.

## Signals and signs (#1441, #1503)

Use `await view.roadNetwork()` on the client and `zone.roads` after the wake on the server. For junction index j, `roads.junctionControl.at(j)` returns the index, kind, offset in ticks and two groups of inbound lane indices. `roads.graph.junction(j).id` is the persistent key. The graph's original control field is the raw OSM hint. The table contains the resolved kind, including defaults. No entries are needed on the interior links of a grouped median.

For each inbound lane, use `roads.limits(lane)[1]` for the front stop station and `roads.pose(lane, station)` for its location and heading. Read `kind(lane)` to distinguish signed from priority approaches. Read `light(lane, roomTick)` for a head, or `junctionLight(offset, group, roomTick)` for a crossing. Use the red of the road being crossed. Time of day has no effect on the phases. #1441 owns the head-count parity test and the meshes.

## Driving (#1501)

Use `approach(roads, lane)` from `packages/server/src/miami-junctions.ts` for the next controlled inbound lane. Keep one mutable record per approaching driver and replace it on reroute or after passing the control. Short lanes require looking ahead across predecessor joins. Pass a negative front station while upstream. Update these inputs from the traffic neighborhood before stepping drivers.

- `front` measures the front bumper in travel metres along the controlled lane.
- `gap` measures metres to the preceding rear bumper along the route, or Infinity when clear.
- `left` reflects the chosen turn. `oncoming` indicates a conflicting oncoming movement.
- `conflicting` means another movement has priority or occupies the conflict area. Use `precedes(other, otherId, car, id)` for all-way stops with simultaneous arrivals. Evaluate against the same tick's arrival state.

Call `permittedAdvance(car, tick, proposedMetres, sim.bridgeStates, venetian)` once per tick, including stationary ticks. The result caps travel after normal acceleration and braking. Cars already past a bar must continue clearing it. A leader leaves 1.5 m of bumper clearance. A required stop lasts 30 ticks after arrival at the line. Queue time upstream does not count.

For gate approaches use `roads.junctionControl.gates.get(lane)`. Brickell reads #1229's slot 4. The optional map from the two Venetian NBI numbers to existing bridge states belongs to #1485. Until then the two pairs of stations can be tested with injected states. Fixed spans have no entries. Keep #1450's spawn and route eligibility checks, even on a controlled lane.

## Audit

Run `pnpm --filter @game/miami roads`, `pnpm miami:hash` and `pnpm assets` after adjusting the bake. Run `pnpm --filter @game/miami exec node --import tsx src/road-audit.ts` to list each default with its stable id, district, kind and offset, plus counts by source and kind. Use `PERF_GROUND=1 PERF_JUNCTIONS=1 pnpm --filter @game/server perf:miami` to measure the approach checks inside the awake benchmark. The probes are synthetic until #1501 adds its population.

Regenerate the register from the repository root with the following command.

```sh
pnpm --filter @game/miami exec node --import tsx src/road-audit.ts | node -e 'const data = JSON.parse(require("node:fs").readFileSync(0,"utf8")); console.log("junction,district,kind,offsetTicks"); for (const row of data.defaults) console.log(row.replaceAll(" ",","))' > docs/miami/junction-defaults.csv
```
