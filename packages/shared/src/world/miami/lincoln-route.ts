import { miamiToLocal, miamiToWorld } from './frame';
import type { MiamiLampRecords } from './lamps-table';
import { MIAMI_LAMP_TYPES } from './street-lights';
import { MIAMI_TREE_SOURCES } from './street-trees';
import type { MiamiTreeRecords } from './trees-table';

/** A 5 m clear lane along the south footway, bending round the Colonie marquee and entrances. */
export const LINCOLN_WEST_WALK: readonly [number, number][] = [
  [-943, -1731], [-916, -1731], [-890, -1730.64], [-865, -1732.6], [-829, -1734.2],
  [-807, -1737.74], [-791, -1738], [-748, -1738.5], [-706, -1739.05], [-645, -1740.98],
  [-611, -1742.34], [-583, -1743.36], [-552, -1744.43], [-528, -1746], [-476, -1747.5],
];

// Estimated pits in the planted/rest sections. Each row is the rounded x of a generated
// south-footway post, followed by its new local x,z (always in the same ownership tile).
// The full and district tables sort differently, so never key these by row number.
type Pits = readonly [number, number, number][];
const poles: Pits = [
  [-922, -921.8, -1735.4], [-907, -908.8, -1748.2], [-892, -902, -1738.4],
  [-877, -897.2, -1750.2], [-862, -889.4, -1737.2], [-847, -884, -1749.8],
  [-832, -862, -1748], [-787, -857.4, -1744.4],
  [-772, -853.2, -1748.8], [-757, -837.4, -1752], [-742, -835.8, -1740.2],
  [-727, -833.8, -1747], [-712, -789.2, -1746.6], [-697, -768.4, -1750],
  [-682, -731, -1750.2], [-667, -690.8, -1756.4],
  [-652, -653.8, -1747.6], [-637, -624, -1755.8], [-622, -598.8, -1748.2],
  [-607, -578.6, -1759.6], [-592, -561.6, -1759.4], [-577, -554.4, -1750.8],
  [-562, -532.4, -1761.8], [-547, -532.8, -1751.8], [-532, -514.6, -1752.6],
  [-517, -511.4, -1761.2], [-502, -508.4, -1754.4], [-487, -490.2, -1761.8],
];

const palms: Pits = [
  [-912, -912, -1744], [-902, -899.1, -1749.7], [-882, -882.1, -1749.7],
  [-872, -875.6, -1747.7], [-852, -846, -1740.3], [-842, -839.3, -1751],
  [-812, -812.9, -1744.5], [-792, -791, -1749.9], [-782, -785.6, -1748.3],
  [-762, -770.2, -1751.45], [-752, -753.8, -1752.9], [-732, -737.9, -1748.3],
  [-722, -724, -1749], [-692, -690.8, -1749.65], [-672, -671.5, -1748.5],
  [-662, -662.9, -1749.1], [-642, -648.2, -1753], [-632, -634.5, -1754.2],
  [-612, -610.7, -1754.4], [-602, -605.8, -1750.9], [-582, -578.7, -1752.1],
  [-572, -570.8, -1754.8], [-552, -551.4, -1759.5], [-542, -541.55, -1752.6],
  [-522, -524, -1752], [-512, -518.3, -1752.6], [-492, -502, -1753.7], [-482, -492.6, -1755.4],
];

/** Five clear metres through the two footways. Use the garden breaks to
 * change sides at the mapped tree clusters and at Drexel Avenue. */
export const LINCOLN_EAST_WALK: readonly [number, number][] = [
  [-476, -1747.5], [-461.5, -1749.1], [-459, -1749.21], [-426, -1750.9],
  [-424, -1754.5], [-423.8, -1766.3], [-422, -1767.8], [-380, -1769],
  [-358, -1769.4], [-339, -1771.3], [-328, -1771.4], [-322, -1767.2],
  [-321.5, -1756], [-319.8, -1754.45], [-258, -1755.3], [-255, -1758.7],
  [-252, -1759], [-245, -1756.5], [-228, -1756.9], [-216, -1756.25],
  [-184, -1757.4], [-150, -1753.4], [-143, -1753.3], [-135.35, -1764.8],
  [-135.25, -1772.5], [-133.3, -1775], [-111, -1782], [-62, -1782],
  [-58, -1778], [-56.5, -1764], [-55.5, -1762.7], [-47.8, -1759.38],
  [-47, -1759.41], [-26, -1760.1], [-16, -1761], [-12, -1760.5], [-7, -1757.5],
];

// Both footways carry generated rows here. Key on both rounded local coordinates.
type EastPits = readonly [number, number, number, number][];
const eastPoles: EastPits = [
  [-472, -1746, -458.4, -1757], [-457, -1747, -447.4, -1757.8], [-442, -1748, -437.8, -1759.6],
  [-427, -1748, -432, -1758.4], [-419, -1770, -420, -1759.6], [-404, -1771, -410.2, -1764.6],
  [-389, -1771, -261.4, -1759], [-374, -1772, -233.4, -1767], [-344, -1773, -227.8, -1761.8],
  [-329, -1773, -211, -1764.4], [-307, -1752, -205.4, -1770], [-292, -1753, -187.2, -1765.6],
  [-277, -1754, -174.8, -1775.6], [-262, -1754, -174.2, -1761.2], [-232, -1755, -172.2, -1776.6],
  [-217, -1756, -168.6, -1760.6], [-202, -1756, -165.4, -1776.8], [-187, -1757, -164.4, -1761.6],
  [-172, -1757, -156.6, -1769.2], [-142, -1758, -141.8, -1763.4], [-120, -1781, -123.4, -1769.4],
  [-105, -1781, -107, -1769.6], [-90, -1782, -87.2, -1777.4], [-75, -1782, -85.8, -1768.2],
  [-60, -1782, -67.6, -1768.4], [-52, -1760, -64.2, -1776.4], [-37, -1760, -49.8, -1777.2],
  [-23, -1760, -41.6, -1762.8],
];
const eastPalms: EastPits = [
  // At Drexel the east trunk is mapped. Nudge only its generated opposite
  // west of the five-metre walk after the new carriageway setback.
  [-138, -1771, -138.3, -1770.9],
  [-432, -1748, -453.2, -1761], [-415, -1771, -412.4, -1756.8], [-335, -1774, -395.6, -1756.2],
  [-312, -1752, -331, -1767.4], [-302, -1753, -318.6, -1767.6], [-282, -1754, -302.8, -1763],
  [-272, -1754, -295.2, -1766.6], [-242, -1755, -285.2, -1761.4], [-222, -1756, -195, -1762.4],
  [-212, -1756, -177.6, -1768.2], [-192, -1757, -168, -1768.6], [-182, -1757, -149.4, -1769],
  [-116, -1781, -103.6, -1776.2], [-96, -1782, -94.6, -1777.2], [-86, -1782, -92.6, -1766.8],
  [-66, -1782, -80, -1777.6], [-42, -1760, -79, -1766], [-32, -1761, -71.2, -1778],
  [-18, -1762, -34.2, -1775.6],
];

/** Once after decoding and before any view or physics owns the buffer. The generic
 * streetscape put rows directly on w425093890. Retain all mapped points. */
export function placeLincolnPosts<T extends MiamiLampRecords | MiamiTreeRecords>(posts: T): T {
  const tree = 'source' in posts;
  const pits = tree ? palms : poles;
  const west = miamiToWorld(-943, -1731).x;
  const east = miamiToWorld(-7, -1761).x;
  const eastPits = tree ? eastPalms : eastPoles;
  for (let i = 0; i < posts.count; i++) {
    if (posts.x[i]! < west || posts.x[i]! > east) continue;
    if (tree) {
      if (MIAMI_TREE_SOURCES[posts.source[i]!] !== 'street') continue;
    } else if (posts.mapped[i] || MIAMI_LAMP_TYPES[posts.type[i]!] !== 'ped-pole') continue;
    const { x, z } = miamiToLocal(posts.x[i]!, posts.z[i]!);
    if (x > -476) {
      if (z < -1785 || z > -1740) continue;
      const pit = eastPits.find(([a, b]) => a === Math.round(x) && b === Math.round(z));
      if (!pit) continue;
      const point = miamiToWorld(pit[2], pit[3]);
      posts.x[i] = point.x;
      posts.z[i] = point.z;
      continue;
    }
    if (Math.abs(z + 1730.6 + (x + 922) * 0.035) > 1) continue;
    const pit = pits.find(([old]) => old === Math.round(x));
    if (!pit) continue;
    const point = miamiToWorld(pit[1], pit[2]);
    posts.x[i] = point.x;
    posts.z[i] = point.z;
  }
  return posts;
}
