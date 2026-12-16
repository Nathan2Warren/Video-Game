import type { OceanDriveCafes } from './ocean-drive-cafes';
import { OCEAN_DRIVE_CAFES } from './ocean-drive-cafes-data';

// OSM w1017291502, in packet-local metres. Positive across is south.
export const ESPANOLA_AXIS = [[-117.21, -1355.39], [1.28, -1359.74]] as const;
const [[x0, z0], [x1, z1]] = ESPANOLA_AXIS;
const slope = (z1 - z0) / (x1 - x0);
export const espanolaAt = (x: number, across: number): [number, number] => [x, z0 + (x - x0) * slope + across];
export const ESPANOLA_YAW = Math.atan2(1, slope);
export const ESPANOLA_BOLLARDS = [-108.8, -6.7].flatMap((x) => [-2.95, -1.8, 1.8, 2.95].map((d) => espanolaAt(x, d)));

// Group the bistro parasols by terrace. The north row leaves gaps for the street palms and benches.
const groups = [
  ['Drexel north', 0x348d9f, -3.25, [-101.4, -97.8, -91.7, -87.9]],
  ['Arcades', 0x9c3942, -3.25, [-71, -67.5, -57, -51]],
  ['Courtyard', 0xdcc49b, -3.18, [-40.8, -37.3, -30.9, -27.6]],
  ['Washington north', 0xb92e47, -3.08, [-11.1]],
  ['Drexel south', 0x717d53, 3.27, [-104.2, -100.8, -97.4, -90.6, -87.2, -83.8, -80.4]],
  ['Plaza', 0xc6956c, 3.29, [-72.8, -69.4, -66, -59.2, -55.8, -52.4]],
  ['Washington south', 0x4e7058, 3.11, [-44.2, -40.8, -37.4, -30.6, -27.2, -23.8, -17.2, -13.8, -10.4]],
] as const;

export const ESPANOLA_TABLES = groups.flatMap(([, , across, xs], i) =>
  xs.flatMap((x) => [...espanolaAt(x, across), ESPANOLA_YAW, 2, OCEAN_DRIVE_CAFES.terraces.length + i]),
);

/** One set of instanced chairs, tables and parasols, and the same table positions in prediction and on the server. */
export const SOUTH_BEACH_CAFES: OceanDriveCafes = {
  ...OCEAN_DRIVE_CAFES,
  terraces: [...OCEAN_DRIVE_CAFES.terraces, ...groups.map(([name, umbrella]) => ({
    name, umbrella, seat: 0x916540, hotel: 'espanola-way', block: 'espanola-way',
  }))],
  tables: [...OCEAN_DRIVE_CAFES.tables, ...ESPANOLA_TABLES],
};

// The projected storefronts share edge 4 of sb-w381111127. The dividing line
// starts halfway between the two places and follows the inward normal.
export const ESPANOLA_PARTY_WALL = { start: [76.3768, -1353.5582], inward: [0.02723584, 0.99962904] } as const;
export const KILL_YOUR_IDLE_DOOR = [72.8191, -1353.4612] as const;
export const LOST_WEAKEND_DOOR = [83.82, -1353.76] as const;
export const LOST_WEAKEND_DISPLAY = { x: 79.9344, z: -1353.6551, width: 5.6, depth: 1.9, yaw: Math.atan2(0.02723584, 0.99962904) } as const;
