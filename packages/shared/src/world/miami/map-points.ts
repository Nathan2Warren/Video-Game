import type { Land } from '../block';
import { miamiToWorld as at } from './frame';
import { MIAMI_LANDS, miamiCentroid } from './lands';

// Public map and arrival points. Packet-local metres from frame.py, with source WGS84 coordinates below.
export const MIAMI_SPOTS = {
  /** Washington Avenue and 5th Street (25.7747 N, 80.1343 W). */
  southBeach: at(-235, -4),
  /** Ocean Drive at 8th Street, on the Lummus Park side (25.7777 N, 80.1311 W). */
  oceanDrive: at(80, -335),
  /** Lummus Park's lawn between Ocean Drive and the beach, at 10th Street (25.7795 N, 80.1307 W). */
  lummusPark: at(145, -540),
  /** Centre of pitch w313194239 and the 9th Street fitness area, respectively. */
  beachVolleyball: at(132.12, -305.30),
  muscleBeach: at(143.1, -454.2),
  /** The Riverwalk on the Miami River's south (Brickell) bank by its mouth, at the wall (about 25.7697 N, 80.1888 W). */
  miamiRiver: at(-5700, 584),
  /** Brickell Avenue at SE 8th Street (25.7661 N, 80.1909 W). */
  brickell: at(-5905, 990),
  /** Flagler Street and SE 2nd Avenue, the old downtown's middle (25.7745 N, 80.1925 W). */
  downtown: at(-6074, 56),
  /** Bayfront Park's east-facing approach from Flagler. */
  bayfrontPark: at(-5500, 63),
  pepperFountain: at(-5369.86, 62.1),
  friendshipTorch: at(-5589.08, -295.8),
  parkStage: at(-5429.8, -136.7),
  /** Watson Island's middle, by the MacArthur Causeway (25.7848 N, 80.1745 W). */
  watsonIsland: at(-4277, -1096),
} as const;

/** Prefer the baked centroid, then the polygon, then its bounds. */
export function landCentroid(l: Land): { x: number; z: number } {
  const known = miamiCentroid(l);
  if (known) return known;
  const o = l.outline;
  let [a, cx, cz] = [0, 0, 0];
  for (let i = 0; o && i < o.length; i++) {
    const [x0, z0] = o[i]!;
    const [x1, z1] = o[(i + 1) % o.length]!;
    const k = x0 * z1 - x1 * z0;
    a += k;
    cx += (x0 + x1) * k;
    cz += (z0 + z1) * k;
  }
  return o && o.length >= 3 && a ? { x: cx / (3 * a), z: cz / (3 * a) } : { x: (l.west + l.east) / 2, z: (l.north + l.south) / 2 };
}

/** Reject stale place names. */
export function miamiLand(name: string): Land {
  const l = MIAMI_LANDS.find((k) => k.name === name);
  if (!l) throw new Error(`no Miami land ${name}`);
  return l;
}

// Island labels use the land centroids.
export const PORT_MIAMI_LAND = 'Dodge Island';
export const FISHER_ISLAND_LAND = 'Fisher Island';
export const VENETIANS_LAND = 'Di Lido Island';
