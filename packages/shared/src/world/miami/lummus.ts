/**
 * Lummus Park's beach dressing (#1446, docs/MIAMI-ISLAND.md MI7): what stands between the park and the sea besides
 * its palms and sea grape (street-trees.ts `lummusTrees`). One pure placement over the committed OpenStreetMap data,
 * run offline by tools/miami/src/lummus.ts into lummus-data.ts (packet-local, a test re-runs it); the client draws it
 * with reused beach models (client/src/miami/lummus-view.ts). Its own module, kept out of the shared barrel: only the
 * lazy Miami chunk reads it.
 *
 * - Dune grass: sea oats through the park's heath and in patches among the northern dune's sea grapes.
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
  /** The northern scrub continues past 17th. Stop at the end of the South Beach Boardwalk way. */
  readonly north: {
    readonly limit: number;
    readonly scrub: LummusArea;
    /** Keep facilities on the landward verge outside dunes, beaches and commercial grounds. */
    readonly excluded: readonly (readonly LummusXZ[])[];
  };
  /** The dune's heath and scrub polygons (landuse.json). */
  readonly dune: readonly LummusArea[];
  /** Footways and paths (streets.json, crosswalks and sidewalks left out). */
  readonly paths: readonly { readonly id: string; readonly widthM: number; readonly points: readonly LummusXZ[]; readonly walkover?: boolean }[];
  /** Approaches to the promenade. All have bike racks, those through 15th also have shade. */
  readonly entries: readonly {
    readonly street: string;
    readonly point: LummusXZ;
    readonly points: readonly LummusXZ[];
    readonly park: boolean;
    readonly kiosk: boolean;
  }[];
  /** Keep racks and shade kiosks clear of mapped buildings, paths and already placed street furniture. */
  readonly obstacles: readonly LummusXZ[];
  readonly buildings: readonly (readonly LummusXZ[])[];
  readonly routes: readonly { readonly widthM: number; readonly points: readonly LummusXZ[] }[];
  /** The shorter paved walks in the lawn, for edging. Each row is width followed by point pairs. */
  readonly walks: number[][];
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
  accessMerge: 12,
  /** The shower stands this far to the side of the walkover's seaward end (m). */
  showerSide: 3,
  /** The 2 m tracks have a clear shoulder on each side. No fixture can narrow the 3 m route. */
  clearWidth: 3,
  /** Bollards: a pair at each walkover end, this far out from the clear edge (m). */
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
  /** Park perimeter for filtering the district's streamed trees. */
  park: readonly LummusXZ[];
  /** Dune grass tufts: x, z, size, yaw. */
  tufts: number[];
  /** Concession sets (an umbrella between two loungers): x, z, yaw (as rotation.y: the loungers' feet, their +x, to the sea; side by side along z), colour index. */
  sets: number[];
  /** Outdoor showers: x, z, yaw. */
  showers: number[];
  /** Pairs of bicycle hoops and open information kiosks, x, z, yaw. */
  racks: number[];
  kiosks: number[];
  /** Lawn walk centres, width followed by x, z pairs. */
  walks: number[][];
  /** Low path lamps: x, z. */
  bollards: number[];
}

export function inRing(r: readonly LummusXZ[], x: number, z: number): boolean {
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
  const north = input.north;
  const northWest = Math.min(...north.scrub.outline.map(([x]) => x));
  const shore = (x: number, z: number) => inBox(x, z) ||
    (z < box.n && z >= north.limit && x >= northWest && x <= box.e);
  const duneAt = (x: number, z: number): LummusArea | null => {
    if (z < box.n) return inArea(north.scrub, x, z) ? north.scrub : null;
    return dune.find((a) => inArea(a, x, z)) ?? null;
  };
  const paths = input.paths.filter((p) => p.points.length >= 2 && p.points.some(([x, z]) => shore(x, z)));
  const pathClear = (x: number, z: number): number => {
    let best = Infinity;
    for (const p of paths) for (let i = 1; i < p.points.length; i++) best = Math.min(best, segDist(p.points[i - 1]![0], p.points[i - 1]![1], p.points[i]![0], p.points[i]![1], x, z) - p.widthM / 2);
    return best;
  };
  const out: LummusDressing = { park: input.park, tufts: [], sets: [], showers: [], bollards: [], racks: [], kiosks: [], walks: input.walks };

  const clearRoute = (x: number, z: number, radius: number): boolean => {
    for (const { widthM, points } of input.routes) {
      const margin = Math.max(widthM, D.clearWidth) / 2 + radius;
      for (let i = 1; i < points.length; i++) {
        const [a, b] = points[i - 1]!, [c, d] = points[i]!;
        if (segDist(a, b, c, d, x, z) < margin) return false;
      }
    }
    return true;
  };
  // Two crossed 1.4 m cards per tuft. Reserve the full span at any yaw plus 5 cm.
  const grassRadius = (size: number): number => 0.7 * size + 0.05;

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
      if (!clearRoute(r2(x), r2(z), grassRadius(r2(size)))) continue;
      out.tufts.push(r2(x), r2(z), r2(size), r2(yaw));
    }
  }

  // Walkovers: paths that cross the dune, each end where it leaves it.
  const ends: { x: number; z: number; ux: number; uz: number; half: number; sea: boolean }[] = [];
  for (const p of paths) {
    // Sample along at 1 m: inside the dune somewhere, with ends outside it.
    const pts = p.points;
    let crosses = p.walkover ?? false;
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
    if (duneAt(seaEnd[0], seaEnd[1]) || !shore(seaEnd[0], seaEnd[1])) continue;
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
  // Most ends meet a second path running along the beach. Stand back from that junction on both
  // sides, keeping the full base and shower arm outside every branch, including the long sand track.
  const clear = ([x, z]: LummusXZ, radius: number): boolean => {
    if (!clearRoute(x, z, radius)) return false;
    return !input.obstacles.some(([a, b]) => Math.hypot(x - a, z - b) < radius + 0.8)
      && !input.buildings.some((b) => inRing(b, x, z) || ringDist(b, x, z) < radius + 1)
      && !input.stations.some((s) => Math.hypot(x - s.x, z - s.z) < 6)
      && !out.bollards.some((a, i) => i % 2 === 0 && Math.hypot(x - a, z - out.bollards[i + 1]!) < radius + 0.7)
      && !out.showers.some((a, i) => i % 3 === 0 && Math.hypot(x - a, z - out.showers[i + 1]!) < radius + 2);
  };
  for (const e of kept) {
    const point = (along: number, side: number): LummusXZ =>
      [r2(e.x + e.ux * along - e.uz * side), r2(e.z + e.uz * along + e.ux * side)];
    const off = Math.max(e.half, D.clearWidth / 2) + D.bollardOut;
    const before = out.bollards.length;
    for (let back = 0; back <= 10; back += 0.5) {
      const left = point(-back, -off), right = point(-back, off);
      if (!clear(left, 0.15) || !clear(right, 0.15)) continue;
      out.bollards.push(...left, ...right);
      break;
    }
    if (before === out.bollards.length) throw new Error(`No clear Lummus lamp pair at ${e.x}, ${e.z}`);
    if (!e.sea) continue;
    // Set showers beyond the intersection, on open sand.
    const count = out.showers.length;
    for (let ahead = 1.5; ahead <= 10 && out.showers.length === count; ahead += 0.5) {
      for (const side of [D.showerSide, -D.showerSide]) {
        const p = point(ahead, side);
        if (duneAt(...p) || !clear(p, 0.55)) continue;
        out.showers.push(...p, r2(Math.atan2(e.ux, e.uz)));
        break;
      }
    }
    if (count === out.showers.length) throw new Error(`No clear Lummus shower at ${e.x}, ${e.z}`);
  }

  // One paired bicycle rack per numbered crossing. The furniture survey has no park racks or kiosks,
  // so infer a clear patch near the end of the mapped walk. Keep even the kiosk eaves off the paths.
  const site = (entry: LummusInput['entries'][number], x: number, z: number, radius: number): boolean => {
    if (entry.park) return inRing(input.park, x, z) && ringDist(input.park, x, z) >= radius && !duneAt(x, z);
    return x < entry.point[0] && z >= north.limit && !north.excluded.some(ring => inRing(ring, x, z) || ringDist(ring, x, z) < radius);
  };
  const reserved: [number, number, number][] = [];
  const place = (entry: LummusInput['entries'][number], radius: number, target: number[]): void => {
    const [x0, z0] = entry.point;
    // The narrow public verge north of the lawn needs a finer angular step around the junction.
    const steps = entry.park ? 24 : 72;
    for (let r = 4; r <= 23; r++) for (let j = 0; j < steps; j++) {
      const angle = (j % 2 ? 1 : -1) * Math.ceil(j / 2) * (2 * Math.PI / steps) - 0.17;
      const x = r2(x0 - Math.cos(angle) * r);
      const z = r2(z0 + Math.sin(angle) * r);
      if (!site(entry, x, z, radius) || !clear([x, z], radius)) continue;
      if (input.buildings.some((b) => inRing(b, x, z) || ringDist(b, x, z) < radius + 2)) continue;
      if (input.obstacles.some(([a, b]) => Math.hypot(x - a, z - b) < radius + 1.5)) continue;
      if (reserved.some(([a, b, d]) => Math.hypot(x - a, z - b) < radius + d + 1)) continue;
      let nearest = Infinity;
      let yaw = 0;
      for (const way of input.routes) for (let k = 1; k < way.points.length; k++) {
        const [a, b] = way.points[k - 1]!;
        const [c, d] = way.points[k]!;
        const gap = segDist(a, b, c, d, x, z) - way.widthM / 2;
        if (gap >= nearest) continue;
        nearest = gap;
        yaw = Math.atan2(b - d, c - a);
        if ((a - x) * Math.sin(yaw) + (b - z) * Math.cos(yaw) < 0) yaw += Math.PI;
      }
      if (nearest < radius + 0.8) continue;
      target.push(x, z, r2(yaw));
      reserved.push([x, z, radius]);
      return;
    }
    throw new Error(`No clear site at Lummus access ${entry.street}`);
  };
  for (const entry of input.entries) place(entry, 0.9, out.racks);
  for (const entry of input.entries) if (entry.kiosk) place(entry, 2, out.kiosks);

  // At several streets a lawn separates the Beachwalk junction from the dune track. Light the
  // junction itself, staggering the posts where a restroom (6th Street) blocks one side.
  for (const entry of input.entries) {
    const { point: [x, z], street } = entry;
    const near = out.bollards.filter((a, i) => i % 2 === 0 && Math.hypot(a - x, out.bollards[i + 1]! - z) < 12);
    let needed = 2 - near.length;
    for (let r = 4; r <= 11 && needed > 0; r++) for (let i = 0; i < 24 && needed > 0; i++) {
      const angle = (i % 2) * Math.PI + Math.floor(i / 2) * Math.PI / 12;
      const p: LummusXZ = [r2(x + Math.cos(angle) * r), r2(z + Math.sin(angle) * r)];
      if (!site(entry, ...p, 0.15) || !clear(p, 0.15)) continue;
      if (reserved.some(([a, b, d]) => Math.hypot(p[0] - a, p[1] - b) < d + 0.75)) continue;
      if (out.bollards.some((a, k) => k % 2 === 0 && Math.hypot(p[0] - a, p[1] - out.bollards[k + 1]!) < 5)) continue;
      out.bollards.push(...p);
      needed--;
    }
    if (needed > 0) throw new Error(`No low lighting site at Lummus access ${street}`);
  }

  // Small patches within the mapped northern dune. Keep the entire 1.4 m card clear of
  // every access path and its shoulders. An independent seed leaves the park unchanged.
  const grass = stream(0x150750);
  const width = Math.max(...north.scrub.outline.map(([x]) => x)) - northWest;
  const groups = Math.round(width * (box.n - north.limit) * D.tuftsPerM2 / 5);
  for (let i = 0; i < groups; i++) {
    const cx = northWest + grass() * width;
    const cz = north.limit + grass() * (box.n - north.limit);
    if (!inArea(north.scrub, cx, cz)) continue;
    for (let j = 0; j < 5; j++) {
      const x = r2(cx + (grass() - 0.5) * 4);
      const z = r2(cz + (grass() - 0.5) * 6);
      const size = r2(D.tuftSize[0] + (D.tuftSize[1] - D.tuftSize[0]) * grass());
      const yaw = r2(grass() * Math.PI);
      if (z >= box.n || z < north.limit || !inArea(north.scrub, x, z)) continue;
      if (!clear([x, z], grassRadius(size))) continue;
      out.tufts.push(x, z, size, yaw);
    }
  }

  // Concessions either side of the park stands and the three mapped stations to 17th.
  input.stations.forEach((st, si) => {
    if (!inBox(st.x, st.z) && !['lifeguard-15th', 'lifeguard-lincoln', 'lifeguard-17th'].includes(st.key)) return;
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
