import { miamiToWorld } from './frame';

// 2023 NOAA orthophoto 585000e2853000n. The ladder and branching frame are about
// 3.5 m apart east-west and 15 m north-south. Turn the pads to follow the ladder.
// Half of this separation along the pad's u and v axes, in metres.
const u = 5.357, v = 5.533;
const north = { u: -u + 2.75, v: -v }, south = { u: u - 2.75, v };

/** Muscle Beach on OSM sand w1183524850. The auxiliary station positions and
 * rubber surfaces are estimates. Leave the sand aisle between the two groups open. */
export const LUMMUS_GYM = {
  x: 143.1, z: -454.2, yaw: -0.54,
  // The sand layer is 25 mm above terrain. Leave 11 mm clear under the mat,
  // including on machines with shallower depth buffers. Top markings reach 48 mm.
  pads: [north, south], halfWidth: 7.75, halfDepth: 3.45, surface: 0.036,
  benchTop: 0.46, dipHeight: 1.12,
  barHeights: [2.16, 2.42], barSpan: 1.55,
  archHeight: 2.52, archSpan: 1.86, archHalfWidth: 0.66,
  equipment: [
    { part: 'tree', u, v },
    { part: 'arch', u: -u, v: -v },
    { part: 'bars', u: north.u + 2.75, v: north.v },
    { part: 'dip', u: south.u - 2.75, v: south.v },
    { part: 'bench', u: north.u - 6.4, v: north.v },
    { part: 'bench', u: north.u + 6.4, v: north.v },
    { part: 'bench', u: south.u - 6.4, v: south.v },
    { part: 'bench', u: south.u + 6.4, v: south.v },
  ],
} as const;

export function gymLocal(u: number, v: number): { x: number; z: number } {
  const { x, z, yaw } = LUMMUS_GYM;
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return { x: x + u * c + v * s, z: z + v * c - u * s };
}

export function gymPoint(u: number, v: number): { x: number; z: number } {
  const { x, z } = gymLocal(u, v);
  return miamiToWorld(x, z);
}

/** Strength work on the sand north of the two sculptural stations. Coordinates
 * are metres in the gym frame. The locker fronts face +v. The heavy benches
 * share the bar at the front of their cage. Keep the north-south aisle open. */
export const WEIGHT_STATIONS = [
  ['locker', -5.75, -16, 0], ['locker', 1.94, -16, 0],
  ['press', -8.15, -12.65, 0], ['rack', -3.35, -12.65, 0],
  ['rack', 0.12, -12.65, 0], ['press', 3.22, -12.65, 0], ['rack', 6.32, -12.65, 0],
  ['bench', -8.15, -11.83, 0], ['bench', 3.22, -11.83, 0],
  ['ropes', -5.75, -13.18, 0],
  ['dumbbells', 9.55, -12.41, -0.27], ['kettles', 11.8, -11.52, -0.56],
  ['incline', 9.48, -9.97, 0.26], ['bench', 7.75, -9.28, -0.49],
  ['balls', -10.13, -15.84, 0.32],
  ['tree', -10.22, -12.28, 0.41], ['tree', 6.53, -15.87, 0],
  ['barbell', 9.94, -6.87, -0.27], ['plates', 8.15, -7.6, 0],
  ['plates', -2.02, -11.8, 0], ['plates', 4.63, -13.14, 0],
  ['dumbbell', 8.86, -9.77, -0.8], ['dumbbell', 10.03, -9.94, -1.35],
  ['kettle', 11.24, -10.55, -0.36], ['kettle', 11.59, -10.37, 0.72],
  ['dumbbells', -13.32, -3.83, 1.36], ['incline', -11.98, -5.51, 0.65],
  ['kettle', -12.23, -3.35, 0.6], ['dumbbell', -11.63, -4.62, 0.48],
] as const;
