import { prismRings, type MiamiBlockout } from './blockout';
import type { BlockoutPart } from './blockout-physics';
import { centreSolids } from './city-centre';
import { CITY_CENTRE } from './heroes';
import { solidParts } from './hero-mesh';

const cache = new WeakMap<MiamiBlockout, BlockoutPart[]>();

/** Keyed like the other custom sites. Keep the survey prisms and street cuts in the
 * building's own tile, with the walkable roof terrace and both covered streets. */
export function cityCentreParts(d: MiamiBlockout): readonly BlockoutPart[] {
  const cached = cache.get(d);
  if (cached) return cached;
  const b = d.ids.indexOf(CITY_CENTRE);
  if (b < 0) return [];
  const tile = d.buildingTile[b]!;
  const outline = prismRings(d, d.buildingPrism[b]!)[0]!;
  const parts = solidParts(CITY_CENTRE, tile, outline, centreSolids(d, b), n => -140000 - n);
  cache.set(d, parts);
  return parts;
}
