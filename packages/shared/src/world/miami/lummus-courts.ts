import { miamiToWorld } from './frame';

/** Lummus to 16th Street (#1533). Packet metres from landuse.json. Columns are OSM way,
 * area centroid x/z, mean heading of the two long sides (radians, +z towards +x) and half
 * length. Use a regulation 8 × 16 m rectangle where it fits. Follow the shorter end lines
 * of the small courts to the nearest decimetre. lummus-courts.test.ts checks every row. */
const PITCHES = [
  ['w1484191595', 114.11, -191.43, 0.00000, 8],
  ['w1312343382', 131.05, -245.30, -0.03345, 6.7],
  ['w313194242', 119.93, -245.52, -0.01993, 7.0],
  ['w313194243', 108.43, -245.96, -0.04902, 7.1],
  ['w492651486', 131.26, -273.59, -0.10478, 8],
  ['w313194241', 119.00, -274.49, -0.08853, 8],
  ['w313194240', 105.05, -275.32, -0.06328, 8],
  ['w313194239', 132.12, -305.30, -0.08624, 8],
  ['w313194238', 120.42, -306.11, -0.08643, 8],
  ['w313194237', 107.45, -307.17, -0.06296, 8],
  ['w1312343683', 135.92, -328.85, -0.20228, 8],
  ['w492651485', 124.21, -331.79, -0.20555, 8],
  ['w313194236', 112.14, -335.03, -0.30553, 8],
  ['w1312343839', 145.66, -379.90, -0.20421, 6.4],
  ['w1312343838', 133.72, -382.51, -0.20291, 6.5],
  ['w1312343837', 150.20, -399.71, -0.17341, 8],
  ['w1312343836', 138.96, -402.75, -0.19752, 7.7],
  ['w1312343835', 155.69, -420.94, -0.15196, 8],
  ['w1312343834', 143.92, -423.48, -0.19902, 8],
  ['w313194257', 226.81, -914.37, -0.09720, 7.6],
  ['w313194256', 213.95, -915.34, -0.10545, 8],
  ['w492651491', 455.80, -1631.03, -0.18156, 8],
] as const;

export interface LummusCourt {
  readonly osm: string;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly halfWidth: number;
  readonly halfLength: number;
}

export const LUMMUS_COURTS: readonly LummusCourt[] = PITCHES.map(([osm, x, z, yaw, halfLength]) =>
  ({ osm, ...miamiToWorld(x, z), yaw, halfWidth: 4, halfLength }));

export const BEACH_VOLLEYBALL = LUMMUS_COURTS.find(c => c.osm === 'w313194239')!;

/** Court to world metres. The net runs east along +across, the southern end is +along. */
export function courtPoint(court: LummusCourt, across: number, along: number): { x: number; z: number } {
  const cos = Math.cos(court.yaw), sin = Math.sin(court.yaw);
  return { x: court.x + across * cos + along * sin, z: court.z - across * sin + along * cos };
}

/** Like VOLLEY_POSTS on Harbor Key, each post stands half a metre beyond the tape.
 * Each gets its own ground height because the sand slopes across the net. */
export const LUMMUS_COURT_POSTS = LUMMUS_COURTS.flatMap(court =>
  [-1, 1].map(side => courtPoint(court, side * (court.halfWidth + 0.5), 0)));
