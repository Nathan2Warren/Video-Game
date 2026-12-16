/**
 * Smooth outlines for Miami's flat ground layers (the blockout's parks, beaches and walks): OSM traces a curving lawn
 * edge or a serpentine walk as a few straight runs, and drawn as they come they read as hard polygon corners (Lummus
 * Park). Drawing only: the data (and everything placed from it: trees, lamps, furniture) keeps its points; the outlines
 * here stay within a few metres of them.
 */

type XZ = readonly [number, number];

/** A land outline's corners turning less than this (radians) stay sharp: already part of a traced curve. */
const ROUND_MIN_TURN = (20 * Math.PI) / 180;
/** How far along each edge a corner's arc starts: this share of the shorter edge, at most ROUND_REACH m. */
const ROUND_SHARE = 0.45;
const ROUND_REACH = 9;
/** One arc piece per this much turn (radians), so a right angle takes 4. */
const ARC_STEP = (22.5 * Math.PI) / 180;

/** The signed turn (radians, -pi..pi) from direction a to direction b. */
function turn(ax: number, az: number, bx: number, bz: number): number {
  return Math.atan2(ax * bz - az * bx, ax * bx + az * bz);
}

/**
 * A closed ring (no repeated last point) with every corner turning more than ROUND_MIN_TURN replaced by a quadratic
 * arc from a point on its incoming edge to one on its outgoing edge. Each arc stays inside the triangle of its corner
 * and those two points, and arcs on one edge never overlap (each takes under half of it), so a simple ring stays simple.
 */
export function roundRing(ring: readonly XZ[]): [number, number][] {
  const n = ring.length;
  if (n < 3) return ring.map(([x, z]) => [x, z]);
  const out: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const [px, pz] = ring[(i + n - 1) % n]!;
    const [cx, cz] = ring[i]!;
    const [nx, nz] = ring[(i + 1) % n]!;
    const [inX, inZ, outX, outZ] = [cx - px, cz - pz, nx - cx, nz - cz];
    const [lin, lout] = [Math.hypot(inX, inZ), Math.hypot(outX, outZ)];
    const a = lin > 1e-6 && lout > 1e-6 ? Math.abs(turn(inX, inZ, outX, outZ)) : 0;
    if (a < ROUND_MIN_TURN) {
      out.push([cx, cz]);
      continue;
    }
    const c = Math.min(ROUND_SHARE * lin, ROUND_SHARE * lout, ROUND_REACH);
    const [sx, sz] = [cx - (inX / lin) * c, cz - (inZ / lin) * c];
    const [ex, ez] = [cx + (outX / lout) * c, cz + (outZ / lout) * c];
    const k = Math.max(2, Math.ceil(a / ARC_STEP));
    for (let j = 0; j <= k; j++) {
      const t = j / k;
      const [u, v, w] = [(1 - t) * (1 - t), 2 * t * (1 - t), t * t];
      out.push([u * sx + v * cx + w * ex, u * sz + v * cz + w * ez]);
    }
  }
  return out;
}

/** A ribbon row: its left and right edge points. */
export type RibbonRow = readonly [XZ, XZ];

/** A walk's bends turning less than this (radians) stay a corner (the mitre is invisible); sharper ones are arcs. A
 * narrow walk's kink is small, and sidewalks are traced in many short gentle bends: narrow ones round only sharp turns. */
const CURVE_MIN_TURN = (8 * Math.PI) / 180;
const CURVE_MIN_TURN_NARROW = (25 * Math.PI) / 180;
const CURVE_NARROW = 1.5;
/** One arc piece per this much turn (radians). */
const CURVE_STEP = (8 * Math.PI) / 180;
/** How far along each segment a bend's arc starts: this share of the segment, at most CURVE_REACH m and CURVE_WIDTHS of the walk's width (a narrow walk's kink is small: a short arc, few pieces). */
const CURVE_SHARE = 0.45;
const CURVE_REACH = 7;
const CURVE_WIDTHS = 1.25;
/** No arc piece shorter than this (m). */
const CURVE_MIN_PIECE = 1.5;

/** The unit direction from point a to point b of a line's points, and its length. */
function dir(xz: Float64Array, a: number, b: number): [number, number, number] {
  const [dx, dz] = [xz[b * 2]! - xz[a * 2]!, xz[b * 2 + 1]! - xz[a * 2 + 1]!];
  const len = Math.hypot(dx, dz);
  return len > 1e-9 ? [dx / len, dz / len, len] : [1, 0, 0];
}

/**
 * The centre and tangent of point p's bend (of a line's points first..last) at arc parameters ts: a quadratic from
 * CURVE_SHARE of the way back along the segment in to as far along the one out, the point its control. A line's
 * end, or a gentle bend, is the point itself with the bend's bisector (the mitre's direction) as its tangent.
 */
function bend(xz: Float64Array, p: number, first: number, last: number, w: number, ts: (k: number) => number[], maxInset?: number): [number, number, number, number][] {
  const [px, pz] = [xz[p * 2]!, xz[p * 2 + 1]!];
  const before = p > first ? dir(xz, p - 1, p) : null;
  const after = p < last ? dir(xz, p, p + 1) : null;
  if (!before || !after) {
    const [tx, tz] = (before ?? after)!;
    return [[px, pz, tx, tz]];
  }
  const a = Math.abs(turn(before[0], before[1], after[0], after[1]));
  let c = Math.min(CURVE_SHARE * before[2], CURVE_SHARE * after[2], CURVE_REACH, CURVE_WIDTHS * 2 * w);
  let tight = false;
  if (maxInset !== undefined && a > 0) {
    // The quadratic's midpoint cuts c sin(a/2) / 2 off the trace. If its radius there would
    // fall below the half-width, keep the node instead of folding the inside of the ribbon.
    const sin = Math.sin(a / 2);
    c = Math.min(c, 2 * maxInset / sin);
    tight = c * (1 - sin * sin) <= w * sin;
  }
  if (tight || a < (w < CURVE_NARROW ? CURVE_MIN_TURN_NARROW : CURVE_MIN_TURN) || a > Math.PI - 1e-3) {
    // In tight bends bias the bisector towards very short segments (under 2 m), so successive
    // rows don't cross on the closely spaced nodes of the Beachwalk's hairpin.
    const u = tight ? Math.min(2, after[2]) : 1;
    const v = tight ? Math.min(2, before[2]) : 1;
    const [ux, uz] = [u * before[0] + v * after[0], u * before[1] + v * after[1]];
    const len = Math.hypot(ux, uz);
    return [len > 1e-6 ? [px, pz, ux / len, uz / len] : [px, pz, before[0], before[1]]];
  }
  const [sx, sz, ex, ez] = [px - before[0] * c, pz - before[1] * c, px + after[0] * c, pz + after[1] * c];
  return ts(Math.max(1, Math.min(Math.ceil(a / 2 / CURVE_STEP), Math.floor(c / CURVE_MIN_PIECE)))).map((t) => {
    const [u, v, w] = [(1 - t) * (1 - t), 2 * t * (1 - t), t * t];
    return [u * sx + v * px + w * ex, u * sz + v * pz + w * ez, (1 - t) * (px - sx) + t * (ex - px), (1 - t) * (pz - sz) + t * (ez - pz)];
  });
}

/**
 * Walk segment p's rows (from point p to p + 1 of a line's points first..last), `w` m each side: the second half of
 * point p's bend, the straight run, the first half of point p + 1's (bend). Rounding each bend as an arc rather than
 * a mitred corner bends a serpentine walk instead of kinking it at every OSM node; neighbouring pieces meet at the
 * arc's middle, computed alike by both, so edge to edge, and each piece's rows are its own (a piece can be drawn
 * alone). Pass maxInset to bound how far the arcs may cut inside the traced corners, in metres.
 */
export function curvedRows(xz: Float64Array, p: number, first: number, last: number, w: number, maxInset?: number): RibbonRow[] {
  const half = (from: number) => (k: number) => Array.from({ length: k + 1 }, (_, j) => from + (0.5 * j) / k);
  const centre = [...bend(xz, p, first, last, w, half(0.5), maxInset), ...bend(xz, p + 1, first, last, w, half(0), maxInset)];
  return centre.map(([x, z, tx, tz]) => {
    const len = Math.hypot(tx, tz) || 1;
    // Left of the walk with x right and z down the map: (-dz, dx), as offset() in miami-blockout-view.ts.
    const [lx, lz] = [(-tz / len) * w, (tx / len) * w];
    return [[x + lx, z + lz], [x - lx, z - lz]] as const;
  });
}

/** How far (m) a sand patch's edge reaches over the lawn round it, its outline drawn ragged within this (sandFringe). */
export const SAND_FRINGE = 1.8;

/**
 * The strip SAND_FRINGE m wide round a sand ring, outside it, where `under` (a point just past each edge's middle)
 * says lawn lies: quads (inner start, inner end, outer end, outer start), each corner with its reach (1 on the ring,
 * 0 at the strip's far side). The sand's material cuts it ragged along noise, so sand meets grass in drifts and tufts
 * rather than a ruled line. Corners take the mean of their edges' normals, so neighbouring quads meet.
 */
export function sandFringe(ring: readonly XZ[], hole: boolean, under: (x: number, z: number) => boolean): { pts: [number, number][]; reach: number[] }[] {
  const n = ring.length;
  if (n < 3) return [];
  let area = 0;
  for (let i = 0; i < n; i++) area += ring[i]![0] * ring[(i + 1) % n]![1] - ring[(i + 1) % n]![0] * ring[i]![1];
  // Outward of an outer ring (away from the sand): the edge's right with positive area, its left with negative; a hole's
  // outward is its inside.
  const sign = (area > 0 ? 1 : -1) * (hole ? -1 : 1);
  const normals = ring.map((a, i) => {
    const b = ring[(i + 1) % n]!;
    const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
    const len = Math.hypot(dx, dz) || 1;
    return [(dz / len) * sign, (-dx / len) * sign] as const;
  });
  const corner = ring.map((_, i) => {
    const [a, b] = [normals[(i + n - 1) % n]!, normals[i]!];
    const [x, z] = [a[0] + b[0], a[1] + b[1]];
    const len = Math.hypot(x, z);
    return len > 1e-6 ? ([x / len, z / len] as const) : b;
  });
  const out: { pts: [number, number][]; reach: number[] }[] = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const [a, b, na, nb, e] = [ring[i]!, ring[j]!, corner[i]!, corner[j]!, normals[i]!];
    if (!under((a[0] + b[0]) / 2 + e[0] * SAND_FRINGE * 0.6, (a[1] + b[1]) / 2 + e[1] * SAND_FRINGE * 0.6)) continue;
    out.push({
      pts: [[a[0], a[1]], [b[0], b[1]], [b[0] + nb[0] * SAND_FRINGE, b[1] + nb[1] * SAND_FRINGE], [a[0] + na[0] * SAND_FRINGE, a[1] + na[1] * SAND_FRINGE]],
      reach: [1, 1, 0, 0],
    });
  }
  return out;
}

/** Whether (x, z) lies inside a ring (even-odd). */
export function inRing(ring: readonly XZ[], x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i]!;
    const [xj, zj] = ring[j]!;
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
