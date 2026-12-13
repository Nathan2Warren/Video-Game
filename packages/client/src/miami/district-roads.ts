import { CrossingsView } from './crossings-view';
import { coastCrossings, isBayRoad } from './coast';
import type { District } from './district';

/** River bridges and downtown overpasses stay with the mainland that surrounds them. */
export function* buildRoads(d: District, bay: boolean): Generator<void, void> {
  const { layout, kit, trees } = d.options;
  const roads = coastCrossings().filter((c) => isBayRoad(c) === bay);
  d.roads = new CrossingsView(roads, layout.lands, kit, trees.profile.tier !== 'low');
  d.group.add(d.roads.group);
  yield* d.roads.build();
}
