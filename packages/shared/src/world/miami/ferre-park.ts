import { miamiToWorld } from './frame';

/** Maurice A. Ferré Park (#1475), packet-local metres. The two lawn fans
 * share a point at the terrace stair. w318160649 provides both arcs.
 * Widths and planted edges follow the 2023 NOAA orthophoto. */
type Plan = [number, number];
// From the foot of the Frost stairs, cross w484587330 and thread the
// gaps in both mapped palm rows before joining the lawn walk (#2022).
export const FERRE_CROSSING: Plan = [-5645.6, -1079.2];

export const FERRE_WALKS: { width: number; points: Plan[] }[] = [
  { width: 5.6, points: [
    [-5699.9, -1091.2], [-5688, -1086.5], [-5682, -1084], [-5660, -1080.1], [-5653, -1079.5],
    [-5644.6, -1079.2], [-5637, -1080], [-5630, -1081.6], [-5613, -1090], [-5558, -1116], [-5520, -1135], [-5508, -1140],
  ] },
  { width: 4.8, points: [
    [-5747.5, -1042.1], [-5689.74, -1069.72], [-5675.7, -1082.8],
  ] },
  { width: 4.6, points: [
    [-5746, -1008.5], [-5741.65, -1008.89], [-5712.61, -1023.31], [-5685.54, -1035.76],
    [-5655.28, -1049.86], [-5612, -1070.2], [-5558, -1095.4], [-5526, -1110.6], [-5507, -1118.6],
  ] },
  { width: 3.6, points: [[-5507, -1118.6], [-5505.22, -1108.23]] },
  { width: 3.4, points: [[-5645.6, -1086.95], FERRE_CROSSING, [-5637.4, -1058.26]] },
  { width: 3.1, points: [
    [-5608.55, -898], [-5588.24, -907.96], [-5572.7, -917.53], [-5548.75, -936.42],
    [-5532.64, -955.35], [-5521.03, -972.49], [-5512.86, -989.2], [-5505.55, -1009.13],
    [-5502.19, -1022.47], [-5499.26, -1041.44], [-5498.98, -1062.77], [-5501.32, -1086.08], [-5505.22, -1108.23],
  ] },
  { width: 3.1, points: [
    [-5505.22, -1108.23], [-5496.52, -1089.54], [-5486.76, -1066.91], [-5471.2, -1038.18],
    [-5454.08, -1012.26], [-5419.81, -971.04], [-5391.39, -945.61],
  ] },
  { width: 3.4, points: [
    [-5505.22, -1108.23], [-5492, -1117], [-5470, -1123], [-5444, -1125], [-5416, -1121], [-5401, -1117], [-5394, -1115],
  ] },
  { width: 5.5, points: [[-5388, -906], [-5391.39, -945.61], [-5394.11, -1023.86], [-5400.44, -1161.9]] },
  { width: 3.3, points: [[-5655.28, -1049.86], [-5611, -1021], [-5576, -1000], [-5521, -972], [-5494, -960]] },
];

/** The two projecting plazas and the recess between them. NOAA CUSP
 * corners moved 0.8 m back from the water. Land is on the left. */
export const FERRE_RAIL: Plan[] = [
  [-5719, -887.8], [-5364.65, -902.65], [-5359.14, -910.18], [-5360.92, -976.18],
  [-5389.51, -989.77], [-5390.52, -1019.88], [-5362.03, -1034.69], [-5365.41, -1104.98],
  [-5394.7, -1118.58], [-5395.7, -1154],
];

/** Bare ground between the rows. Only the general park scatter is
 * suppressed. Every mapped OSM tree remains at its measured position. */
const lawn: Plan[] = [
  [-5651, -1040], [-5559, -1082], [-5503, -1105], [-5452, -1120], [-5427, -1107],
  [-5420, -970], [-5466, -957], [-5537, -979], [-5598, -1005], [-5632, -1016],
];
const origin = miamiToWorld(-5500, -1000);
export function ferreLawn(wx: number, wz: number): boolean {
  const x = wx - origin.x - 5500, z = wz - origin.z - 1000;
  if (x < -5651 || x > -5420 || z < -1120 || z > -957) return false;
  let inside = false;
  for (let i = 0; i < lawn.length; i++) {
    const [a, b] = lawn[i]!, [c, d] = lawn[(i + 1) % lawn.length]!;
    if ((b > z) !== (d > z) && x < a + (c - a) * (z - b) / (d - b)) inside = !inside;
  }
  return inside;
}

/** Bands through the surveyed rows. Three ranks on the museum side,
 * two along the seawall and the single curved avenue across the lawn. */
export function ferrePalm(wx: number, wz: number): boolean {
  const x = wx - origin.x - 5500, z = wz - origin.z - 1000;
  if (x < -5744 || x > -5388 || z < -1140 || z > -886) return false;
  if (x < -5395 && Math.abs(z + 894 + 0.0417 * (x + 5725)) < 9) return true;
  if (x < -5500 && Math.abs(z + 1067 + 0.465 * (x + 5630)) < 13.7) return true;
  if (x < -5690 && z < -1010 && z > -1052) return true;
  return x > -5498 && x < -5410 && z > -1100 && z < -967 && Math.abs(x + 5499 - (z + 1108) * 0.52 - 0.00155 * (z + 1108) ** 2) < 9;
}

/** Step along the centre line by arc length. A single row on the verge
 * keeps the street-lantern poles and pools out of the middle of the walk. */
export function ferreLights(place: (x: number, z: number, yaw: number) => void): void {
  const run = (points: Plan[], offset: number, spacing: number) => {
    let cursor = spacing / 2;
    for (let i = 1; i < points.length; i++) {
      const [ax, az] = points[i - 1]!, [bx, bz] = points[i]!;
      const dx = bx - ax, dz = bz - az, d = Math.hypot(dx, dz);
      for (; cursor < d; cursor += spacing) {
        const p = miamiToWorld(ax + (dx * cursor - dz * offset) / d, az + (dz * cursor + dx * offset) / d);
        place(p.x, p.z, Math.atan2(-dz, dx));
      }
      cursor -= d;
    }
  };
  run(FERRE_RAIL, -4.4, 20);
  for (const { width, points } of FERRE_WALKS) run(points, width / 2 + 0.75, 22);
}
