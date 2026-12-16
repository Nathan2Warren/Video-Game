import type { SailLoft, TowerShaft } from './tower-record';

/** Geometry is shared by the district skin, the distant skyline, prediction and the room.
 * Inputs here are all relative. The blockout supplies the only world-space outline. */
type Point = [number, number];
export type SailDimensions = Pick<TowerShaft, 'fromM' | 'roofM' | 'floors' | 'floorM' | 'depthM'> & {
  loft: Omit<SailLoft, 'rim' | 'frame'> & { rim: { outM: number; thickM: number }; frame: { thickM: number } };
};
export interface SailPiece {
  ring: Point[];
  cap: Point[];
  from: number;
  top: number;
  openTop: boolean;
  finish?: 'rim' | 'frame' | 'pool' | 'canopy' | 'screen' | 'louvre' | 'shade';
  depths?: number[];
  floor?: number;
}
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** PCA of the perimeter (integrate each edge, so subdividing the nose cannot skew the axis). */
function axis(ring: readonly Point[]) {
  let length = 0, x = 0, z = 0;
  const edges = ring.map(([ax, az], i) => {
    const [bx, bz] = ring[(i + 1) % ring.length]!;
    const weight = Math.hypot(bx - ax, bz - az);
    length += weight;
    x += weight * (ax + bx) / 2;
    z += weight * (az + bz) / 2;
    return { ax, az, bx, bz, weight };
  });
  x /= length;
  z /= length;
  let xx = 0, xz = 0, zz = 0;
  for (const { ax, az, bx, bz, weight } of edges) {
    const u = (ax + bx) / 2 - x, v = (az + bz) / 2 - z;
    xx += weight * (u * u + (bx - ax) ** 2 / 12);
    zz += weight * (v * v + (bz - az) ** 2 / 12);
    xz += weight * (u * v + (bx - ax) * (bz - az) / 12);
  }
  const gap = Math.hypot(xx - zz, 2 * xz);
  if (!(gap > 1e-5)) throw new Error('Sail needs a long axis');
  const dx = Math.sqrt(Math.max(0, (1 + (xx - zz) / gap) / 2));
  const dz = (xz < 0 ? -1 : 1) * Math.sqrt(Math.max(0, (1 - (xx - zz) / gap) / 2));
  function project(a: number, b: number) {
    const uv = ring.map(([px, pz]) => [(px - x) * a + (pz - z) * b, (pz - z) * a - (px - x) * b] as Point);
    const min = Math.min(...uv.map(([u]) => u));
    const span = Math.max(...uv.map(([u]) => u)) - min;
    for (const p of uv) p[0] -= min;
    const cut = (u: number): Point => {
      let lo = Infinity, hi = -Infinity;
      for (let i = 0; i < uv.length; i++) {
        const [p, r] = uv[i]!, [q, s] = uv[(i + 1) % uv.length]!;
        if (u < Math.min(p, q) || u > Math.max(p, q) || p === q) continue;
        const v = mix(r, s, (u - p) / (q - p));
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
      }
      if (!(hi > lo)) throw new Error('Invalid sail cross section');
      return [lo, hi];
    };
    const width = (u: number) => { const [lo, hi] = cut(u); return hi - lo; };
    const point = (u: number, v: number): Point => [x + (min + u) * a - v * b, z + (min + u) * b + v * a];
    const along = ([px, pz]: Point) => (px - x) * a + (pz - z) * b - min;
    return { span, cut, width, point, along };
  }
  const p = project(dx, dz);
  return p.width(p.span * 0.18) > p.width(p.span * 0.82) ? p : project(-dx, -dz);
}

/** Unit outward mitre of a clockwise-in-world (positive x,z area) plate, limited at acute turns. */
export function sailOffset(ring: Point[], i: number, distance: number): Point {
  const n = ring.length, [x, z] = ring[i]!;
  const [px, pz] = ring[(i + n - 1) % n]!, [qx, qz] = ring[(i + 1) % n]!;
  const a = Math.hypot(x - px, z - pz), b = Math.hypot(qx - x, qz - z);
  const nx = (z - pz) / a, nz = (px - x) / a, mx = (qz - z) / b, mz = (x - qx) / b;
  const k = distance / Math.max(1 / 3, 1 + nx * mx + nz * mz);
  return [x + (nx + mx) * k, z + (nz + mz) * k];
}

export function sailPieces(outline: Point[], s: SailDimensions): SailPiece[] {
  const { span, cut, width, point, along } = axis(outline);
  const { loft, depthM, floors, roofM } = s;
  const { profile, round, wave, insetM } = loft;
  const [deck, brow] = profile.filter((r) => r.side === 'above').map((r) => r.k) as [number, number];
  if (profile.at(-1)?.k !== floors || !(deck < brow && brow < floors)) throw new Error('Invalid sail grid');
  const y = (k: number) => k === floors ? roofM : s.fromM + k * s.floorM;
  const limits = (k: number, above: boolean) => {
    const i = profile.findIndex((p) => p.k > k || (p.k === k && p.side !== (above ? 'below' : 'above')));
    const b = profile[i]!;
    if (b.k === k) return b;
    const a = profile[i - 1]!, t = (k - a.k) / (b.k - a.k);
    return { west: mix(a.west, b.west, t), east: mix(a.east, b.east, t) };
  };
  // The two long edges do not converge symmetrically. Clip each side to its own
  // cross-section. Shoulder and return samples keep their correspondence through a span.
  const plate = (k: number, above: boolean) => {
    const { west, east } = limits(k, above);
    const left = Math.max(span * 0.055, west * span + insetM);
    const right = Math.min(span * 0.983, east * span - insetM);
    if (right - left < 5) throw new Error('Empty sail plate');
    const upper = k > deck && k < brow || (k === deck && above) || (k === brow && !above);
    const radius = (u: number) => Math.min(0.38 * (right - left), round * width(u) * 0.46);
    const l = left + (upper ? 2.4 : radius(left + (right - left) * 0.1));
    const r = right - radius(right - (right - left) * 0.05);
    const ring: Point[] = [], depths: number[] = [];
    const side = (u: number, factor: number, phase: number) => {
      const [lo, hi] = cut(u);
      const half = (hi - lo) / 2 - insetM;
      if (!(half > 0.2)) throw new Error('Sail narrower than glass inset');
      const bow = Math.min(half / 4, loft.bowM) * (phase * 2 - 1) ** 2;
      ring.push(point(u, (lo + hi) / 2 + factor * (half - bow)));
      const taper = Math.max(0, Math.min(1, (u - l) / 6, (r - u) / 6));
      depths.push(depthM + taper * wave.rangeM / 2 * Math.cos(2 * Math.PI * u / wave.pitchM));
    };
    const n = k > brow || (k === brow && above) ? 8 : upper ? 14 : 30;
    for (let i = 0; i < n; i++) side(mix(l, r, i / n), -1, i / n);
    for (let i = 0; i < 10; i++) side(r + (right - r) * Math.sin(Math.PI * i / 10), -Math.cos(Math.PI * i / 10), 1);
    for (let i = n; i > 0; i--) side(mix(l, r, i / n), 1, i / n);
    for (let i = 0; i < 14; i++) side(l - (l - left) * Math.sin(Math.PI * i / 14), Math.cos(Math.PI * i / 14), 0);
    return { ring, depths, l, r };
  };
  const pieces: SailPiece[] = [];
  const solid = (finish: NonNullable<SailPiece['finish']>, ring: Point[], from: number, top: number, cap = ring) =>
    pieces.push({ ring, cap, from, top, finish, openTop: false });
  let foot = plate(0, true);
  for (let k = 0; k < floors; k++) {
    const step = k + 1 === deck || k + 1 >= brow;
    const head = k >= brow ? foot : plate(k + 1, false);
    const top = k === floors - 1 ? roofM - 1.6 : y(k + 1);
    pieces.push({ ring: foot.ring, cap: head.ring, from: y(k), top, depths: foot.depths, floor: k, openTop: !step });
    foot = step ? plate(k + 1, true) : head;
  }

  const terrace = pieces[deck - 1]!.cap;
  const cutoff = limits(deck, true).west * span;
  // Only the exposed half of this level has a cantilever. Segment the fascia into
  // closed strips, so its interior stays open even on concave deck outlines.
  for (let i = 0; i < terrace.length; i++) {
    const j = (i + 1) % terrace.length;
    if (Math.max(along(terrace[i]!), along(terrace[j]!)) > cutoff) continue;
    const lip = (v: number) => sailOffset(terrace, v, depthM + loft.rim.outM * Math.min(1, (cutoff - along(terrace[v]!)) / 10));
    solid('rim', [terrace[i]!, lip(i), lip(j), terrace[j]!], y(deck) - loft.rim.thickM, y(deck) + 0.32);
  }
  const strip = (u: number, v: number, w: number, d: number) =>
    [point(u, v), point(u + w, v), point(u + w, v + d), point(u, v + d)];
  const mid = (u: number) => { const [a, b] = cut(u); return (a + b) / 2; };
  const pool = span * 0.16;
  const centreline = mid(pool + span * 0.1);
  solid('shade', strip(pool - 0.45, centreline - 5.45, span * 0.2 + 0.9, 10.9), y(deck), y(deck) + 0.12);
  solid('pool', strip(pool, centreline - 5, span * 0.2, 10), y(deck) + 0.12, y(deck) + 0.18);
  // Four small open sun shades along the north edge of the pool. Keep the river side clear.
  for (let i = 0; i < 4; i++) {
    const u = pool + span * (0.008 + i * 0.05), v = centreline - 11;
    const width = span * 0.034;
    if (cut(u)[0] + insetM + 2 > v || cut(u + width)[0] + insetM + 2 > v) continue;
    solid('shade', strip(u, v, width, 3.7), y(deck) + 2.5, y(deck) + 2.76);
    for (const side of [u + 0.1, u + width - 0.24]) solid('shade', strip(side, v + 0.18, 0.14, 1.9), y(deck), y(deck) + 2.5);
  }
  // Two dark projecting returns frame the open, glazed west balconies.
  const t = loft.frame.thickM;
  const lip = limits(brow, false).west * span;
  for (const side of [0, 1] as const) {
    const rail = (u: number) => strip(u, cut(u + 3)[side] + (side ? -2 : 2), 2.1, t);
    solid('frame', rail(cutoff + 2), y(deck), y(brow), rail(lip + 2));
  }
  const [a, b] = cut(lip + 3);
  solid('frame', strip(lip - 3, a + 2, 7.1, b - a - 4 + t), y(brow) - t, y(brow) + 0.18);
  const centre = foot.l + (foot.r - foot.l) * 0.25;
  const oval = (radius: number) => Array.from({ length: 16 }, (_, i) => point(centre + radius * Math.cos(i * Math.PI / 8), mid(centre) + radius * 0.8 * Math.sin(i * Math.PI / 8)));
  solid('frame', oval(3.7), roofM - 1.6, roofM - 0.42);
  solid('canopy', oval(6), roofM - 0.42, roofM);
  // Slatted panel in the first eight river-side levels, behind the projecting white edge.
  const x0 = span * 0.29, x1 = span * 0.41;
  const south = (u: number, d: number) => point(u, cut(u)[1] + d);
  solid('screen', [south(x0, -0.1), south(x1, -0.1), south(x1, 0.35), south(x0, 0.35)], y(0), y(8));
  for (let i = 0; i < 32; i++) {
    const level = y(0) + (i + 0.5) * s.floorM / 4;
    solid('louvre', [south(x0, 0.35), south(x1, 0.35), south(x1, 0.58), south(x0, 0.58)], level, level + 0.22);
  }
  return pieces;
}
