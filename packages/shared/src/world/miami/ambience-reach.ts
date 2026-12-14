import { coastGrid, coastInside } from '../coast-grid';
import { miamiToWorld } from './frame';
import { MIAMI_BEACH, MIAMI_BEACH_SAND } from './lands';
import { DINING } from './ambience-data';

/**
 * How far each district sound carries. Both curves are amplitude factors on a bed's zone weight, so a bed that is
 * out of reach drops back to the ordinary city bed instead of playing at full level across the whole zone.
 */

/**
 * Surf is full on the wet sand, then falls off to nothing SURF_REACH m inland, so Ocean Drive and the lawn do not hear
 * the waves. The Atlantic is east of the island, so the distance to the water is marched east until the sand ends.
 */
export const SURF_FULL = 20;
export const SURF_REACH = 150;
const STEP = 10;
export function surfReach(x: number, z: number): number {
  const rings = [MIAMI_BEACH, MIAMI_BEACH_SAND].map((l) => (l.outline ? coastGrid(l.outline) : null));
  let wet = SURF_REACH;
  for (let d = 0; d < SURF_REACH; d += STEP) {
    if (!rings.some((g) => g && coastInside(g, x + d, z))) {
      wet = d;
      break;
    }
  }
  const t = Math.min(1, Math.max(0, (wet - SURF_FULL) / (SURF_REACH - SURF_FULL)));
  return (1 - t) * (1 - t);
}

/** Cutlery and table chatter belong to a restaurant's seating: full level within DINING_FULL m of a venue, gone by DINING_REACH. */
export const DINING_FULL = 8;
export const DINING_REACH = 20;
/** What the Drive bed keeps between venues (its traffic and street hum, with the chatter ducked). */
export const DINING_HUM = 0.1;

const venues = DINING.map(([x, z]) => {
  const p = miamiToWorld(x, z);
  return [p.x, p.z] as const;
});

export function diningReach(x: number, z: number): number {
  let near = Infinity;
  for (const [vx, vz] of venues) near = Math.min(near, Math.hypot(x - vx, z - vz));
  const t = Math.min(1, Math.max(0, (DINING_REACH - near) / (DINING_REACH - DINING_FULL)));
  return DINING_HUM + (1 - DINING_HUM) * t;
}
