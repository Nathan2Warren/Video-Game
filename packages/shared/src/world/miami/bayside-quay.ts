import { miamiToWorld, navd88ToGameY } from './frame';
import type { ZoneCrossings } from '../../physics';
import type { DockLadder } from '../dock-ladders';
import type { Plan } from './bayfront-shapes';

// NOAA CUSP bank, clockwise around the open basin from the west quay to
// the head of w958820158. The OSM marina concession is further offshore.
export const QUAY: Plan[] = [
  [-5455.2, -533.7],
  [-5449.58, -365.5],
  [-5449.48, -362.5],
  [-5448.8, -342],
  [-5446.8, -332.2],
  [-5441.9, -322.1],
  [-5437.9, -317.1],
  [-5427.5, -308.3],
  [-5404.4, -297.6],
  [-5402.4, -303.1],
  [-5313.4, -266.3],
  [-5315.1, -262.7],
  [-5310.5, -260.6],
  [-5309.5, -262.5],
  [-5304.5, -262.2],
  [-5301.9, -268.2],
  [-5300.8, -294.2],
  [-5285.4, -308.9],
  [-5287.2, -311.2],
  [-5285.9, -312.5],
  [-5266.2, -312.3],
  [-5195.3, -465.6],
];

// #1341, measured 18 m at 6c-bayfront-092-001-cap. Extension to the rest of the basin is estimated.
export const QUAY_Y = navd88ToGameY(0.662);
export const BOARD_Y = QUAY_Y + 0.067;
export const QUAY_SEGMENTS = QUAY.slice(1).map(([u, v], i) => {
  const [x, z] = QUAY[i]!;
  const length = Math.hypot(u - x, v - z);
  const nx = (v - z) / length,
    nz = (x - u) / length;
  const at = (d: number, out = 0): Plan => [x - nz * d + nx * out, z + nx * d + nz * out];
  return { length, nx, nz, at };
});

// Keep the gangway mouths clear. Distances are along the bank, in metres.
export const QUAY_LADDERS: DockLadder[] = [];
const stations = [21, 64, 107, 150, 193, 236, 279, 322, 356, 408, 444, 494, 537, 580, 615];
let walked = 0;
for (const { length, nx, nz, at } of QUAY_SEGMENTS) {
  for (const station of stations) {
    if (station < walked || station >= walked + length) continue;
    const [x, z] = at(station - walked, 0.52);
    QUAY_LADDERS.push({ ...miamiToWorld(x, z), nx, nz, top: BOARD_Y });
  }
  walked += length;
}

export function withQuayLadders(zone: ZoneCrossings): ZoneCrossings {
  return { ...zone, ladders: [...(zone.ladders ?? []), ...QUAY_LADDERS] };
}
