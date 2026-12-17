import { ViaductIndex, type Viaduct } from '../../viaduct';
import type { CrossingBox } from './crossings';
import { miamiToWorld, navd88ToGameY } from './frame';

// #1228. NOAA US5MIACB ed. 5 update 1, BRIDGE 725. The chord through
// the two side midpoints is the navigation line, not the road normal.
const west = miamiToWorld(-6188.237, 609.2555);
const east = miamiToWorld(-6157.988, 581.2775);
const length = Math.hypot(east.x - west.x, east.z - west.z);
const nx = (west.z - east.z) / length;
const nz = (east.x - west.x) / length;
const offset = (p: { x: number; z: number }) => (p.x - west.x) * nx + (p.z - west.z) * nz;

/** Leave room beyond the charted half-width for the fender, both columns
 * and their skew cap. Intersect the actual fitted road with that strip. */
export function southMiamiPierClear(v: Viaduct): [number, number] {
  const cuts: number[] = [];
  const reserve = 13.7 + 1.5 + v.width / 2;
  for (let i = 1; i < v.points.length; i++) {
    const a = offset(v.points[i - 1]!), b = offset(v.points[i]!);
    for (const edge of [-reserve, reserve]) {
      if ((a < edge) === (b < edge)) continue;
      cuts.push(v.s[i - 1]! + (v.s[i]! - v.s[i - 1]!) * (edge - a) / (b - a));
    }
  }
  if (cuts.length !== 2) throw new Error('South Miami Avenue must span the charted channel');
  return [cuts[0]!, cuts[1]!];
}

// SLCONS 344 and 424, east to west. Retain all four curved wings.
// GC-10468 (1998). Thickness and pile pitch are interpreted, see the register.
const fenders = [
  [
    [-6148.96, 547.365], [-6150.921, 551.353], [-6153.103, 555.232], [-6155.487, 558.99],
    [-6158.072, 562.605], [-6158.649, 563.351], [-6189.076, 590.959], [-6190.735, 591.922],
    [-6194.264, 593.737], [-6197.904, 595.332], [-6201.637, 596.706], [-6205.44, 597.848],
  ],
  [
    [-6140.309, 590.904], [-6142.755, 591.174], [-6145.158, 591.687], [-6147.49, 592.443],
    [-6149.751, 593.41], [-6151.889, 594.608], [-6153.907, 596.016], [-6155.772, 597.611],
    [-6157.327, 599.204], [-6187.398, 627.552], [-6189.592, 629.57], [-6191.594, 631.764],
    [-6193.425, 634.112], [-6195.045, 636.603], [-6196.463, 639.225], [-6197.521, 641.58],
  ],
] as const;

export function southMiamiFenders(foot: number): CrossingBox[] {
  const boxes: CrossingBox[] = [];
  const top = navd88ToGameY(1.55);
  for (const line of fenders) {
    const points = line.map(([x, z]) => {
      const p = miamiToWorld(x, z);
      // The source narrows to 27.0 m at the east bend. Move only points
      // whose beam would encroach, allowing for the laps at its ends.
      const d = offset(p);
      const shift = Math.sign(d) * Math.max(0, 13.7 + 0.32 + 0.05 - Math.abs(d));
      return { x: p.x + nx * shift, z: p.z + nz * shift };
    });
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1]!, b = points[i]!;
      const dx = b.x - a.x, dz = b.z - a.z;
      boxes.push({
        kind: 'fender', joined: (i > 1 ? 1 : 0) | (i + 1 < points.length ? 2 : 0),
        x: (a.x + b.x) / 2, y: (foot + top) / 2, z: (a.z + b.z) / 2,
        sx: Math.hypot(dx, dz) + 0.08, sy: top - foot, sz: 0.64, yaw: Math.atan2(dz, dx),
      });
    }
  }
  return boxes;
}

// First opposing curb steps in both NOAA 2021 passes, 42 m after the OSM
// routing split. Packet-local z, west x, east x. Keep the paint before it flush.
const island = [
  [715.5, -6175, -6174.2], [716, -6175.2, -6174.1], [718, -6175.6, -6174.1],
  [720, -6176.1, -6174.3], [722, -6176.7, -6174.6], [724, -6177.4, -6174.8],
  [726, -6178, -6175.2], [728, -6178.8, -6175.7], [730, -6179.5, -6176.6],
  [732, -6180.4, -6177.7], [734, -6181.4, -6179], [736, -6182.4, -6180.6],
  [738, -6183.3, -6181.9], [740, -6184.3, -6183.3],
] as const;

export function southMiamiIsland(v: Viaduct) {
  const road = new ViaductIndex([v]);
  return island.map(([z, left, right]) => {
    const p = miamiToWorld((left + right) / 2, z);
    // The tip runs onto the bank beyond the deck's square end.
    const h = road.surfaceAt(p.x, p.z)?.h ?? v.points.at(-1)!.h;
    return { ...p, h, half: (right - left) / 2 };
  });
}

export function southMiamiKerbs(v: Viaduct): CrossingBox[] {
  const points = southMiamiIsland(v);
  return points.slice(1).map((b, i) => {
    const a = points[i]!;
    const dx = b.x - a.x, dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    return {
      kind: 'island', x: (a.x + b.x) / 2, y: (a.h + b.h) / 2, z: (a.z + b.z) / 2,
      sx: len, sy: 0.4, sz: 2 * Math.min(a.half, b.half) * dz / len,
      yaw: Math.atan2(dz, dx), grade: (b.h - a.h) / len,
    };
  });
}
