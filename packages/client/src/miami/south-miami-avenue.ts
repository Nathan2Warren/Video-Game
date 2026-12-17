import { groundFieldOf, LANE_WIDTH, miamiGroundY, miamiToWorld, ViaductIndex, VIADUCT_BARRIER, WATER_LEVEL, type Land } from '@game/shared';
import { crossingBoxes, southMiamiIsland, type MiamiCrossing } from '@game/shared/miami-crossings-code';
import { capAt, column, place, prism, rectPlan, stationAt, sweepBy, sweepSection, tint, type Part, type Station } from './crossings-geometry';
import { bedY, TONE, type Buckets } from './crossings-dress';

/** Galvanised top rail and stanchions seated on the concrete coping. */
export function southMiamiRail(run: Station[], u: number): Part[] {
  const top = VIADUCT_BARRIER + 0.32;
  const profile = [[u - 0.06, top - 0.1], [u + 0.06, top - 0.1], [u + 0.06, top], [u - 0.06, top], [u - 0.06, top - 0.1]] as const;
  const parts = sweepSection(run, profile);
  const first = run[0]!.s, length = run.at(-1)!.s - first;
  const n = Math.ceil(length / 10);
  for (let i = 0; i < n; i++) {
    const p = stationAt(run, first + length * (i + 0.5) / n);
    parts.push(place(column(rectPlan(0.12, 0.1), p.h + VIADUCT_BARRIER, p.h + top - 0.09), p.x + p.rx * u, 0, p.z + p.rz * u, 0));
  }
  return parts.map((p) => tint(p, TONE.galvanised));
}

type Bucket = (x: number, z: number) => Buckets;

/** Two horizontal rubbing beams and regularly spaced piles. The full
 * collision strip is solid to a hull even between the individual piles. */
export function southMiamiFenderParts(m: MiamiCrossing, lands: readonly Land[], fine: boolean, bucket: Bucket): void {
  let sincePile = 0;
  for (const b of crossingBoxes(m)) {
    if (b.kind !== 'fender') continue;
    const top = b.y + b.sy / 2;
    const { wet } = bucket(b.x, b.z);
    // The lap covers both ends between consecutive rubbing beams.
    const beam = (y: number, h: number) => {
      const part = prism(rectPlan(b.sz, h), -b.sx / 2, b.sx / 2, b.joined !== 3);
      wet.push(tint(place(part, b.x, y, b.z, b.yaw), 0x756957));
    };
    if (!fine) {
      // Combine the beams on Low, but keep piles at the ends of every wing.
      beam(top - 0.89, 1.52);
    } else {
      for (const y of [WATER_LEVEL + 0.33, top - 0.35]) beam(y, 0.48);
    }
    // Resolve the exposed wings more closely than the long hidden bents.
    const under = b.sx > 30;
    const spacing = under ? (fine ? 3.2 : 8) : (fine ? 1.6 : 5);
    sincePile += b.sx;
    if (!fine && b.joined === 3 && sincePile < spacing) continue;
    sincePile = 0;
    const n = Math.max(1, Math.round(b.sx / spacing));
    for (let i = 0; i < n; i++) {
      const s = (b.sx - 0.08) * ((i + 0.5) / n - 0.5);
      const x = b.x + s * Math.cos(b.yaw), z = b.z + s * Math.sin(b.yaw);
      const bottom = Math.min(WATER_LEVEL - 0.5, bedY(lands, x, z));
      wet.push(tint(place(column(rectPlan(0.5, 0.48), bottom, top, true), x, 0, z, b.yaw), 0x978b76));
    }
  }
}

// Across the approach, increasing packet z. The 2023 orthophoto shows a
// single stripe until the wedge. Keep the lanes together over both OSM
// bridge intervals. The turn follows 8fbc754b to w756213847 on the bank.
const nose = [
  [673.22, -6175.97], [680, -6175.6], [690, -6175.05], [699, -6174.81],
  [703, -6174.79], [707, -6174.88], [709, -6175.02, -6174.52],
  [712, -6175.18, -6174.14], [714, -6175.34, -6173.93],
] as const;

export function southMiamiFork(m: MiamiCrossing, lands: readonly Land[], fine: boolean, bucket: Bucket): void {
  const road = new ViaductIndex([m.viaduct]);
  const field = groundFieldOf(lands);
  const kerb = southMiamiIsland(m.viaduct);
  const { concrete, paint, road: asphalt } = bucket(kerb[0]!.x, kerb[0]!.z);
  const island = kerb.filter((_, i) => fine || i === 0 || i % 2 === 1).map((p) => ({ ...p, s: p.z, rx: -1, rz: 0 }));
  const profile = (w: number): [number, number][] => fine
    ? [[w, -0.12], [w, 0.16], [w - 0.07, 0.2], [-w + 0.07, 0.2], [-w, 0.16], [-w, -0.12]]
    : [[w, -0.12], [w, 0.2], [-w, 0.2], [-w, -0.12]];
  const edge = (i: number) => (q: typeof island[number]): [number, number] => {
    const [u, y] = profile(q.half)[i]!;
    return [u, q.h + y];
  };
  for (let i = 0; i < (fine ? 5 : 3); i++) concrete.push(tint(sweepBy(island, edge(i), edge(i + 1)), TONE.deck));
  for (const dir of [-1, 1] as const) {
    const tip = dir < 0 ? island[0]! : island.at(-1)!;
    concrete.push(tint(capAt(tip, profile(tip.half), dir), TONE.barrier));
  }

  const rows = [
    ...nose.map(([z, west, east]) => ({ ...miamiToWorld(west, z), gap: (east ?? west) - west })),
    // Span the half-metre nose with a single paint chord from 714 to
    // 716. Its sharper curb return must not kink the outer lane line.
    ...kerb.slice(1).map((p) => ({ x: p.x - p.half - 0.36, z: p.z, gap: p.half * 2 + 0.72 })),
  ].map((p) => ({ ...p, s: p.z, h: 0, rx: -1, rz: 0 }));
  // Horizontal sections widen as the roads turn west. Use a longer
  // baseline than the half-metre nose so a curb step cannot kink the paint.
  const lanes = rows.map((p, i) => {
    const a = rows[Math.max(0, i - 2)]!, b = rows[Math.min(rows.length - 1, i + 2)]!;
    const width = (dx: number) => LANE_WIDTH * Math.hypot(1, dx / (b.z - a.z));
    return { ...p, through: width(b.x - a.x), turn: width(b.x + b.gap - a.x - a.gap) };
  });
  type Row = typeof lanes[number];
  const strip = (path: Row[], left: (q: Row) => number, right: (q: Row) => number, lift: number) => {
    const at = (offset: (q: Row) => number) => (p: Row): [number, number] => {
      const u = offset(p);
      const x = p.x - u;
      const deck = road.surfaceAt(x, p.z)?.h ?? 0;
      return [u, Math.max(deck, miamiGroundY(x, p.z, field)) + lift];
    };
    return sweepBy(path, at(left), at(right));
  };
  const line = (path: Row[], offset: (q: Row) => number, color = 0xeeeee8) =>
    paint.push(tint(strip(path, (p) => offset(p) + 0.075, (p) => offset(p) - 0.075, 0.06), color));
  const from = (z: number) => lanes.filter((p) => p.z >= miamiToWorld(0, z).z);
  // Continue the turn lane onto the bank. The through lanes already
  // have the full-width ramp under them.
  asphalt.push(strip(from(703), (p) => -p.gap + 0.25, (p) => -p.gap - p.turn - 0.25, 0.025));
  // The a49587bf curb returns at the skew landing. Ease just the
  // outside stripe inward here so all 15 cm stay on the asphalt.
  const curb = miamiToWorld(0, 732).z;
  line(lanes, (p) => 2 * p.through - Math.max(0, 0.18 - 0.05 * Math.abs(p.z - curb)));
  line(lanes, (p) => -p.gap - p.turn, 0xe8b02a);
  line(from(699), () => 0);
  line(from(707), (p) => -p.gap);
  // Preserve the normal 3 m dash and 9 m gap through the bend.
  const at = (z: number): Row => {
    const s = miamiToWorld(0, z).z;
    const i = lanes.findIndex((q) => q.z >= s);
    const a = lanes[i - 1]!, b = lanes[i]!;
    const t = (s - a.z) / (b.z - a.z);
    return { ...a, z: s, s, x: a.x + (b.x - a.x) * t, through: a.through + (b.through - a.through) * t };
  };
  for (let z = 679; z <= 736; z += 12) {
    const dash = [at(z), at(z + 3)];
    line(dash, (p) => p.through);
    if (z < 699) line(dash, () => 0);
  }
}
