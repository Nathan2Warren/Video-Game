/**
 * Lummus Park's beach dressing (#1446, docs/MIAMI-ISLAND.md MI7): what stands between the park and the sea besides
 * its palms and sea grape (street-trees.ts `lummusTrees`). One pure placement over the committed OpenStreetMap data,
 * run offline by tools/miami/src/lummus.ts into lummus-data.ts (packet-local, a test re-runs it); the client draws it
 * with reused beach models (client/src/miami/lummus-view.ts). Its own module, kept out of the shared barrel: only the
 * lazy Miami chunk reads it.
 *
 * - Dune grass: sea oats as tufts through the dune's heath polygons (the scrub is the trees' sea grape thicket).
 * - Beach accesses: every path that crosses the dune (the numbered-street walkovers) gets an outdoor shower on the sand
 *   at its seaward end and low path lamps (bollards) at both ends.
 * - Concessions: rental umbrellas with two loungers each, in two rows either side of each lifeguard stand (the stand's
 *   frame: its hut faces the sea), one colour per stand.
 *
 * Every count, offset and spacing here is an estimate from photos (docs/miami/approximations.md, "Lummus Park").
 */

/** A point or polygon ring in packet-local metres. */
export type LummusXZ = readonly [number, number];

export interface LummusArea {
  readonly class: string;
  readonly outline: readonly LummusXZ[];
  readonly holes?: readonly (readonly LummusXZ[])[];
}

export interface LummusInput {
  /** Lummus Park's outline (OSM w76677464). */
  readonly park: readonly LummusXZ[];
  /** The dune's heath and scrub polygons (landuse.json). */
  readonly dune: readonly LummusArea[];
  /** Footways and paths (streets.json, crosswalks and sidewalks left out). */
  readonly paths: readonly { readonly id: string; readonly widthM: number; readonly points: readonly LummusXZ[] }[];
  /** The lifeguard stands (stations.ts MIAMI_STATIONS): packet-local centre and yaw (hut front, -z, to the sea). */
  readonly stations: readonly { readonly key: string; readonly x: number; readonly z: number; readonly yaw: number }[];
}

/** The placement's numbers (estimates, see the header). */
export const LUMMUS_DRESS = {
  /** The dune is dressed this far east of the park's box (m): its polygons reach past the park's outline. */
  duneReach: 160,
  /** Dune grass tufts per m² of heath, their size range (m), and their clearance from a path's edge (m). */
  tuftsPerM2: 1 / 5,
  tuftSize: [0.55, 1.1] as const,
  tuftPathClear: 0.6,
  /** Two walkover ends closer than this are one access (m). */
  accessMerge: 18,
  /** The shower stands this far to the side of the walkover's seaward end (m). */
  showerSide: 3,
  /** Bollards: a pair at each walkover end, this far out from the path's edge (m). */
  bollardOut: 0.6,
  /** Concessions: sets per row each side of a stand, their pitch along the shore, the first set's gap from the stand,
   * and the two rows' distances seaward of the stand (m). */
  setsPerSide: 5,
  setPitch: 4.6,
  setGap: 9,
  rows: [3, 8] as const,
  /** No set within this of the dune, nor of a shower (m). */
  setDuneClear: 3,
} as const;

/** Canopy and cushion colours of the concessions (one per stand): the rental stands' navy, sun yellow, royal blue and teal. */
export const LUMMUS_CANOPIES = [0x1d3c78, 0xf0c14a, 0x2b62b5, 0x2a8f8c] as const;

export interface LummusDressing {
  /** Dune grass tufts: x, z, size, yaw. */
  tufts: number[];
  /** Concession sets (an umbrella between two loungers): x, z, yaw (as rotation.y: the loungers' feet, their +x, to the sea; side by side along z), colour index. */
  sets: number[];
  /** Outdoor showers: x, z, yaw. */
  showers: number[];
  /** Low path lamps: x, z. */
  bollards: number[];
}

function inRing(r: readonly LummusXZ[], x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, zi] = r[i]!;
    const [xj, zj] = r[j]!;
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

function inArea(a: LummusArea, x: number, z: number): boolean {
  if (!inRing(a.outline, x, z)) return false;
  for (const h of a.holes ?? []) if (inRing(h, x, z)) return false;
  return true;
}

/** Distance from (x, z) to segment a-b. */
function segDist(ax: number, az: number, bx: number, bz: number, x: number, z: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
  return Math.hypot(ax + dx * t - x, az + dz * t - z);
}

/** Distance from (x, z) to a ring's edge. */
function ringDist(r: readonly LummusXZ[], x: number, z: number): number {
  let best = Infinity;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) best = Math.min(best, segDist(r[j]![0], r[j]![1], r[i]![0], r[i]![1], x, z));
  return best;
}

/** A seeded 0..1 stream (mulberry32). */
function stream(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const r2 = (v: number): number => Math.round(v * 100) / 100;

/** The dressing (packet-local metres, rounded to cm). Deterministic. */
export function lummusDressing(input: LummusInput): LummusDressing {
  const D = LUMMUS_DRESS;
  const box = { w: Infinity, e: -Infinity, n: Infinity, s: -Infinity };
  for (const [x, z] of input.park) {
    box.w = Math.min(box.w, x);
    box.e = Math.max(box.e, x);
    box.n = Math.min(box.n, z);
    box.s = Math.max(box.s, z);
  }
  box.e += D.duneReach;
  const inBox = (x: number, z: number): boolean => x >= box.w && x <= box.e && z >= box.n && z <= box.s;
  const dune = input.dune.filter((a) => a.outline.some(([x, z]) => inBox(x, z)));
  const duneAt = (x: number, z: number): LummusArea | null => dune.find((a) => inArea(a, x, z)) ?? null;
  const paths = input.paths.filter((p) => p.points.length >= 2 && p.points.some(([x, z]) => inBox(x, z)));
  const pathClear = (x: number, z: number): number => {
    let best = Infinity;
    for (const p of paths) for (let i = 1; i < p.points.length; i++) best = Math.min(best, segDist(p.points[i - 1]![0], p.points[i - 1]![1], p.points[i]![0], p.points[i]![1], x, z) - p.widthM / 2);
    return best;
  };
  const out: LummusDressing = { tufts: [], sets: [], showers: [], bollards: [] };

  // Dune grass through the heath.
  const rnd = stream(0x1446);
  for (const a of dune) {
    if (a.class !== 'heath') continue;
    let [w, e, n, s] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const [x, z] of a.outline) [w, e, n, s] = [Math.min(w, x), Math.max(e, x), Math.min(n, z), Math.max(s, z)];
    w = Math.max(w, box.w);
    e = Math.min(e, box.e);
    n = Math.max(n, box.n);
    s = Math.min(s, box.s);
    if (!(e > w && s > n)) continue;
    const darts = Math.round((e - w) * (s - n) * D.tuftsPerM2);
    for (let k = 0; k < darts; k++) {
      const x = w + rnd() * (e - w);
      const z = n + rnd() * (s - n);
      const size = D.tuftSize[0] + (D.tuftSize[1] - D.tuftSize[0]) * rnd();
      const yaw = rnd() * Math.PI;
      if (!inArea(a, x, z) || pathClear(x, z) < D.tuftPathClear) continue;
      out.tufts.push(r2(x), r2(z), r2(size), r2(yaw));
    }
  }

  // Walkovers: paths that cross the dune, each end where it leaves it.
  const ends: { x: number; z: number; ux: number; uz: number; half: number; sea: boolean }[] = [];
  for (const p of paths) {
    // Sample along at 1 m: inside the dune somewhere, with ends outside it.
    const pts = p.points;
    let crosses = false;
    for (let i = 1; i < pts.length && !crosses; i++) {
      const [ax, az] = pts[i - 1]!;
      const [bx, bz] = pts[i]!;
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az)));
      for (let k = 0; k <= n && !crosses; k++) if (duneAt(ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n)) crosses = true;
    }
    if (!crosses) continue;
    const first = pts[0]!;
    const last = pts[pts.length - 1]!;
    const [seaEnd, seaPrev, landEnd, landNext] = first[0] > last[0] ? [first, pts[1]!, last, pts[pts.length - 2]!] : [last, pts[pts.length - 2]!, first, pts[1]!];
    if (duneAt(seaEnd[0], seaEnd[1]) || !inBox(seaEnd[0], seaEnd[1])) continue;
    const dir = (a: LummusXZ, b: LummusXZ): [number, number] => {
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    };
    const [sx, sz] = dir(seaPrev, seaEnd);
    ends.push({ x: seaEnd[0], z: seaEnd[1], ux: sx, uz: sz, half: p.widthM / 2, sea: true });
    const [lx, lz] = dir(landNext, landEnd);
    ends.push({ x: landEnd[0], z: landEnd[1], ux: lx, uz: lz, half: p.widthM / 2, sea: false });
  }
  ends.sort((a, b) => a.z - b.z || a.x - b.x);
  const kept: typeof ends = [];
  for (const e of ends) if (!kept.some((k) => k.sea === e.sea && Math.hypot(k.x - e.x, k.z - e.z) < D.accessMerge)) kept.push(e);
  for (const e of kept) {
    // (ux, uz) points out of the path at this end; (-uz, ux) is its side.
    const [px, pz] = [-e.uz, e.ux];
    const off = e.half + D.bollardOut;
    for (const side of [-1, 1]) out.bollards.push(r2(e.x + px * off * side), r2(e.z + pz * off * side));
    if (e.sea) {
      const x = e.x + e.ux * 1.5 + px * D.showerSide;
      const z = e.z + e.uz * 1.5 + pz * D.showerSide;
      if (!duneAt(x, z)) out.showers.push(r2(x), r2(z), r2(Math.atan2(e.ux, e.uz)));
    }
  }

  // Concessions either side of each stand inside the park's stretch.
  input.stations.forEach((st, si) => {
    if (!inBox(st.x, st.z)) return;
    // The hut's front (-z in the stand's frame) turned by yaw: seaward. Along the shore: its x axis.
    const [sx, sz] = [-Math.sin(st.yaw), -Math.cos(st.yaw)];
    const [ax, az] = [Math.cos(st.yaw), -Math.sin(st.yaw)];
    for (const row of D.rows) for (const side of [-1, 1]) for (let i = 0; i < D.setsPerSide; i++) {
      const along = side * (D.setGap + i * D.setPitch);
      const x = st.x + ax * along + sx * row;
      const z = st.z + az * along + sz * row;
      if (dune.some((a) => inArea(a, x, z) || ringDist(a.outline, x, z) < D.setDuneClear)) continue;
      if (pathClear(x, z) < 1.5) continue;
      let nearShower = false;
      for (let k = 0; k < out.showers.length; k += 3) if (Math.hypot(out.showers[k]! - x, out.showers[k + 1]! - z) < 4) nearShower = true;
      if (nearShower) continue;
      out.sets.push(r2(x), r2(z), r2(st.yaw + Math.PI / 2), si % LUMMUS_CANOPIES.length);
    }
  });
  return out;
}
