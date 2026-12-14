import { tileAt, tileKey } from '@game/shared';
import type { MiamiCrossing } from '@game/shared/miami-crossings-code';
import type { MiamiDistrictChunk } from '@game/shared/miami-tables';
import { CrossingsView } from './crossings-view';
import { coastCrossings, isBayRoad } from './coast';
import type { District } from './district';
import type { ViewIndex } from './district-index';

/**
 * The district that draws a road: the bay's causeways their own ('crossings'); a river or canal bridge or an overpass
 * the district whose tile its middle stands on when that is South Beach (Miami Beach's canal bridges, the Alton Road
 * flyover), else Brickell and Downtown, which surround the rest.
 */
export function roadDistrict(road: MiamiCrossing, owners: ViewIndex | null | undefined): MiamiDistrictChunk {
  if (isBayRoad(road)) return 'crossings';
  const pts = road.data.points;
  const [a, b] = [pts[0]!, pts[pts.length - 1]!];
  const { tx, tz } = tileAt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
  return owners?.get(tileKey(tx, tz)) === 'south-beach' ? 'south-beach' : 'brickell-downtown';
}

/** Builds the roads this district draws (roadDistrict). */
export function* buildRoads(d: District): Generator<void, void> {
  const { layout, kit, trees, owners } = d.options;
  const roads = coastCrossings().filter((c) => roadDistrict(c, owners) === d.plan.id);
  if (!roads.length) return;
  d.roads = new CrossingsView(roads, layout.lands, kit, trees.profile.tier !== 'low');
  d.group.add(d.roads.group);
  yield* d.roads.build();
}
