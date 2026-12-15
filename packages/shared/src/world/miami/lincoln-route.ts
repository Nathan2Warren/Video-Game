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
  [-832, -862, -1748], [-802, -859.6, -1737.6], [-787, -857.4, -1744.4],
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

/** Once after decoding and before any view or physics owns the buffer. The generic
 * streetscape put rows directly on w425093890. Retain mapped points and the north walk. */
export function placeLincolnPosts<T extends MiamiLampRecords | MiamiTreeRecords>(posts: T): T {
  const tree = 'source' in posts;
  const pits = tree ? palms : poles;
  const west = miamiToWorld(-943, -1731).x;
  const east = miamiToWorld(-476, -1747.5).x;
  for (let i = 0; i < posts.count; i++) {
    if (posts.x[i]! < west || posts.x[i]! > east) continue;
    if (tree) {
      if (MIAMI_TREE_SOURCES[posts.source[i]!] !== 'street') continue;
    } else if (posts.mapped[i] || MIAMI_LAMP_TYPES[posts.type[i]!] !== 'ped-pole') continue;
    const { x, z } = miamiToLocal(posts.x[i]!, posts.z[i]!);
    if (Math.abs(z + 1730.6 + (x + 922) * 0.035) > 1) continue;
    const pit = pits.find(([old]) => old === Math.round(x));
    if (!pit) continue;
    const point = miamiToWorld(pit[1], pit[2]);
    posts.x[i] = point.x;
    posts.z[i] = point.z;
  }
  return posts;
}
