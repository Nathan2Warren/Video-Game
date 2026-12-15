import type { CafeTable } from '../lantern-cafe';
import { prismRings, type MiamiBlockout } from './blockout';
import { miamiToLocal } from './frame';
import type { Plan } from './bayfront-shapes';

type Pose = { x: number; z: number; yaw: number };
type Shop = Pose & { w: number; name: string; buildingId: string };
type Shade = Pose & { w: number; d: number };
export type LincolnTable = CafeTable & { id: string };

/** All positions are packet-local; yaw 0 faces south. Shared between the lazy view and solids. */
export interface LincolnMall {
  paving: Plan[][];
  planters: Plan[][];
  fountains: Plan[][];
  lamps: Plan[];
  benches: Pose[];
  bins: Plan[];
  shades: Shade[];
  tables: LincolnTable[];
  shops: Shop[];
}

/** Roof-only OSM shade structures. Exclude the old solid-to-grade prisms together. */
export const LINCOLN_WEST_CANOPIES = [
  'sb-w589663846', 'sb-r8313322', 'sb-w589992947', 'sb-w589663843',
  'sb-w589663835', 'sb-w589663836', 'sb-w589663837', 'sb-w589663838',
  'sb-w589663839', 'sb-w589663841', 'sb-w589663842',
];

export const LINCOLN_WEST_BLOCKS = [-943, -820, -702, -589, -476] as const;

/** The blockout already contains the OSM garden polygons to the decimetre.
 * Keep their concavities, especially the recess around the triangular fountain. */
export function lincolnGardens(data: MiamiBlockout, west: number, east: number, north: number, south: number): Plan[][] {
  const gardens: Plan[][] = [];
  for (let i = 0; i < data.useKind.length; i++) {
    if (data.useKind[i] !== 0) continue;
    const ring = data.useRing[i]!;
    const start = data.useRingStart[ring]!;
    const end = data.useRingStart[ring + 1]!;
    const p = miamiToLocal(data.useXz[2 * start]!, data.useXz[2 * start + 1]!);
    if (p.x < west || p.x >= east || p.z < north || p.z > south) continue;
    const outline: Plan[] = [];
    for (let k = start; k < end; k++) {
      const { x, z } = miamiToLocal(data.useXz[2 * k]!, data.useXz[2 * k + 1]!);
      outline.push([x, z]);
    }
    gardens.push(outline);
  }
  return gardens;
}

/** Bisect each frontage into bays on the real wall line, using the mall-facing
 * normal. The first name belongs to the first bay in the wall's own direction. */
export function lincolnShops(data: MiamiBlockout, walls: readonly [string, number, string[]][]): Shop[] {
  const shops: Shop[] = [];
  for (const [buildingId, atX, names] of walls) {
    const index = data.ids.indexOf(buildingId);
    if (index < 0) continue;
    const ring = prismRings(data, data.buildingPrism[index]!)[0]!.map(([x, z]) => miamiToLocal(x, z));
    let best = Infinity;
    let edge = -1;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!;
      const b = ring[(i + 1) % ring.length]!;
      if ((a.x - atX) * (b.x - atX) > 0 || Math.abs(a.x - b.x) < 4) continue;
      const distance = Math.abs((a.z + b.z) / 2 + 1773.4 + atX * 0.033);
      if (distance < best) {
        best = distance;
        edge = i;
      }
    }
    if (edge < 0) continue;
    const a = ring[edge]!;
    const b = ring[(edge + 1) % ring.length]!;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const yaw = Math.atan2(-dz, dx);
    const w = Math.hypot(dx, dz) / names.length;
    names.forEach((name, i) => {
      const k = (i + 0.5) / names.length;
      shops.push({ x: a.x + dx * k, z: a.z + dz * k, yaw, w: w - 0.35, name, buildingId });
    });
  }
  return shops;
}

/** Restaurant groups in the clear gaps between planted sections. The spacing
 * and chair facing follow Caffè Lanterna; table IDs survive insertion of a new terrace. */
export function lincolnTerrace(id: string, x: number, z: number, count: number, yaw = 0.034): LincolnTable[] {
  return Array.from({ length: count }, (_, i) => {
    const offset = (i - (count - 1) / 2) * 3.32;
    const tx = x + offset * Math.cos(yaw);
    const tz = z - offset * Math.sin(yaw);
    const r = i % 2 === 0 ? 0.4 : 0.52;
    const seats = i % 2 === 0 ? 2 : 4;
    const chairs = Array.from({ length: seats }, (_, j) => {
      const facing = yaw + j * 2 * Math.PI / seats;
      return { x: tx - (r + 0.32) * Math.sin(facing), z: tz - (r + 0.32) * Math.cos(facing), yaw: facing };
    });
    return { id: 'lincoln-' + id + '-' + i, x: tx, z: tz, r, chairs };
  });
}

/** A strip cut at the crossing kerbs. Endpoints are centreline stations. */
export function lincolnStrip(a: Plan, b: Plan, halfWidth: number): Plan[] {
  return [[a[0], a[1] + halfWidth], [b[0], b[1] + halfWidth], [b[0], b[1] - halfWidth], [a[0], a[1] - halfWidth]];
}

export function lincolnWest(data: MiamiBlockout): LincolnMall {
  const planters = lincolnGardens(data, -943, -476, -1764, -1733);
  // w764682181 is only 1.77 m², smaller than the blockout's 4 m² minimum.
  planters.push([[-841.34, -1745.26], [-840.9, -1744.03], [-839.67, -1744.39], [-840.02, -1745.69]]);
  const shade = (x: number, z: number, w: number, d: number, yaw = 0.034): Shade => ({ x, z, w, d, yaw });
  const bench = (x: number, z: number, yaw = 0.034): Pose => ({ x, z, yaw });
  return {
    paving: [
      lincolnStrip([-932, -1742.8], [-824.6, -1745.9], 16.75),
      lincolnStrip([-815, -1746.4], [-706.1, -1750.2], 16.2),
      lincolnStrip([-696.8, -1750.5], [-593.1, -1754], 16.1),
      lincolnStrip([-584.3, -1754.3], [-481.1, -1757.6], 16.15),
    ],
    planters,
    fountains: [
      // w564772330, w564772332 and w564772307 (OSM via Overture).
      [[-804.2, -1744.63], [-802.73, -1743.36], [-800.81, -1743], [-798.97, -1743.66],
        [-797.72, -1745.14], [-797.39, -1747.01], [-798.03, -1748.8], [-799.47, -1750.03],
        [-801.35, -1750.4], [-803.18, -1749.79], [-804.45, -1748.34], [-804.82, -1746.45]],
      [[-642.33, -1752.09], [-642.21, -1748.47], [-619.74, -1749.19], [-619.85, -1752.82]],
      [[-555.95, -1758.77], [-555.58, -1751.6], [-541.65, -1755.77]],
    ],
    // The other 28 beds receive the existing district's pedestrian poles (placeLincolnPosts).
    lamps: [
      [-920, -1748.6], [-919.8, -1743], [-916.6, -1736.8], [-912.6, -1745.2],
      [-859.6, -1737.6], [-840.8, -1744.4], [-681.4, -1745], [-669.8, -1746.8], [-661.6, -1747.2], [-500.8, -1761.4],
    ],
    benches: [
      bench(-919, -1751.6, Math.PI), bench(-902, -1742.4, Math.PI), bench(-867, -1744.6),
      bench(-849, -1745.7), bench(-837, -1737.3), bench(-806.8, -1747, -Math.PI / 2),
      bench(-788, -1744.5), bench(-735, -1745.15), bench(-724, -1745.5), bench(-684, -1742.9),
      bench(-649, -1745.5), bench(-639, -1747.3), bench(-605, -1745.9), bench(-566, -1748.7),
      bench(-548, -1749), bench(-517, -1750.1), bench(-497, -1750.9),
    ],
    bins: [[-925, -1743], [-844, -1745], [-795.5, -1744], [-719, -1743], [-687, -1742.6],
      [-610, -1745.7], [-576, -1749], [-500, -1750.9]],
    shades: [
      // Open parapets over the paths of w589663846 and r8313322, with the basin and palms left open.
      shade(-809.8, -1747, 4.3, 8.4), shade(-779.8, -1749.3, 5.2, 6.4),
      shade(-753.2, -1745.1, 12.6, 2.2), shade(-745, -1749.8, 3.1, 8.2),
      shade(-731, -1753, 24.6, 2.2), shade(-715.4, -1749.7, 5.7, 8.2),
      shade(-675.3, -1752.6, 3.2, 3.2, Math.PI / 4), shade(-658.6, -1753.5, 3.2, 3.2, Math.PI / 4),
      ...[-531.4, -527.1, -522.3, -517.7, -512.9, -508.6, -503.8].map((x, i) =>
        shade(x, (i % 2 === 0 ? -1756.4 : -1760.1) - 0.16 * i, 3.15, 3.15, Math.PI / 4)),
    ],
    tables: [
      ...lincolnTerrace('alton', -884, -1742.4, 4),
      ...lincolnTerrace('lenox', -758, -1749.4, 4),
      ...lincolnTerrace('michigan', -627.5, -1746.3, 5),
      ...lincolnTerrace('jefferson', -573.25, -1758.65, 2),
    ],
    // Ground-floor parody names selected from the same block's #1342 place records.
    // 1111 Lincoln Road, including its duplicate outline, is not a shop wall here.
    shops: lincolnShops(data, [
      ['sb-w903188510', -856, ['Spoonbill Deli', 'Pelican Bakery', 'Lighthouse Surf']],
      ['sb-w297682367', -913, ['Saltwater Grocer']],
      ['sb-w297682367', -881, ['Sandpiper Bakery', 'Gecko Grill', 'Coconut Gallery', 'Mellow Taqueria', 'Lagoon & Tradewind']],
      ['sb-w564772308', -835, ['Galería Sundial']],
      ['sb-w397665081', -799, ['Terrazzo Surf']],
      ['sb-w564772303', -773, ['Maison Dolphin']],
      ['sb-w564772302', -754, ['Bright Thread', 'Terrazzo Boutique']],
      ['sb-w1183429548', -733, ['Conch Rentals', 'Sandy Reef Surf Shop', 'Turquoise Pelican Shop']],
      ['sb-w564772311', -783, ['The Mellow Cup']],
      ['sb-w564772310', -768, ['Maison Sunray']],
      ['sb-w564772309', -751, ['Moonfish Supply']],
      ['sb-w589360340', -735, ['Starfish Café', 'Café Driftwood']],
      ['sb-w589360345', -681, ['Parrotfish Gallery']],
      ['sb-w589360369', -651, ['Poinciana & Sea Turtle', 'Sapodilla Wellness', 'Windward Thread', 'Miami Beach Rentals']],
      ['sb-w764057652', -616, ['Espanola Manatee House', 'Jetty Partners']],
      ['sb-w564772304', -675, ['Mellow Grouper Bar', 'Neon Ibis Outfitters', 'Galería Papaya']],
      ['sb-w589360382', -643, ['Shady Thread', 'Coconut Wellness']],
      ['sb-w589360388', -622, ['Sailfish Atelier']],
      ['sb-w589360394', -610, ['Egret Boutique']],
      ['sb-w589554841', -552, ['Maison Mangrove', 'Moonlit Sailfish Kitchen', 'Starlit Thread', 'Snapper Bistro']],
      ['sb-w589554842', -513, ['Conch Boutique', 'Flamingo Rotisserie', 'The Azure Cup', 'Gecko Gallery']],
      ['sb-w589554843', -568, ['Veranda Surf']],
      ['sb-w589554847', -544, ['Maison Seahorse', 'Maison Veranda', 'Salt Starfish Surf Shop']],
      ['sb-w589554848', -523, ['Anhinga & Flamingo']],
      ['sb-w589554849', -502, ['Tamarind Rotisserie', 'The Balmy Lantern']],
    ]),
  };
}
