import { miamiToWorld } from './frame';
import { MIAMI_TILE, tileAt, tileKey } from './grid';
import { groundFieldTouches, MIAMI_GROUND_DATUM, sampleTile, type GroundCutScratch, type MiamiGroundField } from './ground';

/**
 * Laying flat ground on Miami's height field (F3 #1571, ground.ts): making a field and cutting polygons along its
 * samples. Out of the entry chunk (subpath @game/shared/miami-ground): only the lazy Miami view, the DEM loader and tests
 * import it.
 */

type Pt = readonly [number, number];

/**
 * A field from its samples (ground.ts MiamiGroundField: per tileKey, (MIAMI_TILE / step + 1)² game-y heights), and
 * optionally each tile's leaf sizes (a log2 cell count per cell: ground-pack.ts decodeGroundLeaves), which a cut follows
 * instead of every sample line. The maps may be live (ground-store.ts fills and empties them): checked as they stand.
 */
export function makeGroundField(step: number, tiles: ReadonlyMap<number, Float32Array>, leaves?: ReadonlyMap<number, Uint8Array>): MiamiGroundField {
  const n = MIAMI_TILE / step;
  if (!Number.isInteger(n) || n < 1) throw new Error(`Miami ground: a ${step} m step doesn't divide the tile`);
  for (const [key, h] of tiles) if (h.length !== (n + 1) * (n + 1)) throw new Error(`Miami ground: tile ${key} has ${h.length} samples`);
  if (leaves) for (const [key, lv] of leaves) if (lv.length !== n * n) throw new Error(`Miami ground: tile ${key} has ${lv.length} leaf cells`);
  const field: MiamiGroundField = { step, tiles, ...(leaves ? { leaves } : {}), cut: (poly, emit, tris, scratch) => (tris ? cutMesh(field, n, poly, tris, emit, scratch) : cutOnField(field, n, poly, emit)) };
  return field;
}

/**
 * Whether any tile touching the box has heights still to come (MiamiGroundField.pending: a live field whose store hasn't
 * decoded it yet): whatever stands on the ground there waits, or it would be made on the datum and stay there.
 */
export function groundPending(field: MiamiGroundField | null | undefined, west: number, east: number, north: number, south: number): boolean {
  if (!field?.pending) return false;
  const [a, b] = [tileAt(west, north), tileAt(east, south)];
  for (let tx = a.tx; tx <= b.tx; tx++) for (let tz = a.tz; tz <= b.tz; tz++) if (field.pending(tileKey(tx, tz))) return true;
  return false;
}

/** groundPending for a plan box. */
export const groundWaits = (field: MiamiGroundField | null | undefined, b: { west: number; east: number; north: number; south: number }): boolean => groundPending(field, b.west, b.east, b.north, b.south);

/** A builder's distance for an item that waits for its ground (groundWaits): sorted after every real one, short of Infinity (taken). */
export const GROUND_WAIT = Number.MAX_VALUE;

/** A convex polygon (x, z) clipped to a box (Sutherland-Hodgman); fewer than three points when nothing is left. */
export function clipToBox(poly: readonly Pt[], x0: number, x1: number, z0: number, z1: number): [number, number][] {
  let out: [number, number][] = poly.map(([x, z]) => [x, z]);
  for (let side = 0; side < 4; side++) {
    const dist = (p: Pt) => (side === 0 ? p[0] - x0 : side === 1 ? x1 - p[0] : side === 2 ? p[1] - z0 : z1 - p[1]);
    const input = out;
    out = [];
    for (let i = 0; i < input.length; i++) {
      const a = input[i]!;
      const b = input[(i + 1) % input.length]!;
      const [da, db] = [dist(a), dist(b)];
      if (da >= 0) out.push(a);
      if (da >= 0 !== db >= 0) {
        const t = da / (da - db);
        out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      }
    }
    if (out.length < 3) return [];
  }
  return out;
}

/** Twice a polygon's signed area (x, z). */
function area2(p: readonly Pt[]): number {
  let a = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += p[j]![0] * p[i]![1] - p[i]![0] * p[j]![1];
  return a;
}

/** A convex polygon (x, z) cut by the line dist = 0, keeping dist >= 0 (Sutherland-Hodgman, one side). */
function clipHalf(poly: readonly Pt[], dist: (p: Pt) => number): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    const [da, db] = [dist(a), dist(b)];
    if (da >= 0) out.push([a[0], a[1]]);
    if (da >= 0 !== db >= 0) {
      const t = da / (da - db);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out.length < 3 ? [] : out;
}

/**
 * A flat convex piece of ground (x, z, wound either way) laid on the field: `emit` gets each piece with every point's
 * height. With no field tile under it, the piece whole at the datum; over a tile with heights, cut along the edges and
 * the north-west to south-east diagonal of each square it crosses (each sample cell, or each leaf where the field has
 * leaves), so every piece lies on one plane of the surface (ground.ts sampleTile) and a mesh of them is that surface
 * exactly. The pieces keep the polygon's winding.
 */
export function groundPieces(field: MiamiGroundField | null | undefined, poly: readonly Pt[], emit: (pts: readonly Pt[], ys: readonly number[]) => void): void {
  if (poly.length < 3) return;
  if (!field) emit(poly, poly.map(() => MIAMI_GROUND_DATUM));
  else field.cut(poly, emit);
}

type Emit = (pts: readonly Pt[], ys: readonly number[]) => void;

/**
 * The part of a convex polygon (in one tile, its NW corner x0, z0) over one leaf square (cell si, sj, k cells a side):
 * cut along the square's NW-SE diagonal into its two planes, each point from this tile's own samples.
 */
function squarePieces(inTile: readonly Pt[], h: Float32Array, n: number, x0: number, z0: number, s: number, si: number, sj: number, k: number, emit: Emit): void {
  const [sx, sz] = [x0 + si * s, z0 + sj * s];
  const square = clipToBox(inTile, sx, sx + k * s, sz, sz + k * s);
  if (square.length < 3 || Math.abs(area2(square)) < 1e-6) return;
  // Its two planes: north-east of the diagonal (x - sx >= z - sz) and south-west of it.
  for (const side of [1, -1]) {
    const piece = clipHalf(square, (p) => side * (p[0] - sx - (p[1] - sz)));
    // (A sliver along a line has no area: nothing to stand on, and a degenerate triangle for the collider.)
    if (piece.length < 3 || Math.abs(area2(piece)) < 1e-6) continue;
    // Held to this square (a point on the tile's east or south edge is the next tile's to tileAt, which may hold no heights).
    emit(
      piece,
      piece.map(([x, z]) => sampleTile(h, n, Math.min(si + k, Math.max(si, (x - x0) / s)), Math.min(sj + k, Math.max(sj, (z - z0) / s)))),
    );
  }
}

type FlatOut = (xs: Float64Array, zs: Float64Array, ys: Float64Array, count: number) => void;

/** Twice a flat polygon's signed area (as area2, term for term). */
function flatArea2(x: Float64Array, z: Float64Array, m: number): number {
  let a = 0;
  for (let i = 0, j = m - 1; i < m; j = i++) a += x[j]! * z[i]! - x[i]! * z[j]!;
  return a;
}

/**
 * The flat buffers cutMesh clips in, kept on its caller's scratch (GroundCutScratch.flat): a polygon in (ax, az) clipped
 * into (bx, bz) and back exactly as clipToBox and clipHalf clip (the same distances, the same order), and the mesh's
 * triangles clipped to the tile held as runs in (px, pz) with their cell boxes.
 */
class FlatClip {
  ax = new Float64Array(64);
  az = new Float64Array(64);
  bx = new Float64Array(64);
  bz = new Float64Array(64);
  ys = new Float64Array(64);
  px = new Float64Array(1024);
  pz = new Float64Array(1024);
  start = new Int32Array(128);
  size = new Int32Array(128);
  boxes = new Int32Array(512);
  count = 0;

  /** One side of a box (0 west, 1 east, 2 north, 3 south at v) from (x, z) into (ox, oz): the count kept, 0 under three. */
  private side(x: Float64Array, z: Float64Array, m: number, ox: Float64Array, oz: Float64Array, side: number, v: number): number {
    let k = 0;
    for (let i = 0; i < m; i++) {
      const j = i + 1 === m ? 0 : i + 1;
      const da = side === 0 ? x[i]! - v : side === 1 ? v - x[i]! : side === 2 ? z[i]! - v : v - z[i]!;
      const db = side === 0 ? x[j]! - v : side === 1 ? v - x[j]! : side === 2 ? z[j]! - v : v - z[j]!;
      if (da >= 0) {
        ox[k] = x[i]!;
        oz[k++] = z[i]!;
      }
      if (da >= 0 !== db >= 0) {
        const t = da / (da - db);
        ox[k] = x[i]! + (x[j]! - x[i]!) * t;
        oz[k++] = z[i]! + (z[j]! - z[i]!) * t;
      }
    }
    return k < 3 ? 0 : k;
  }

  /** (ax, az)'s first m points clipped to the box, back in (ax, az): the count (0 when under three are left). */
  toBox(m: number, x0: number, x1: number, z0: number, z1: number): number {
    m = this.side(this.ax, this.az, m, this.bx, this.bz, 0, x0);
    if (m) m = this.side(this.bx, this.bz, m, this.ax, this.az, 1, x1);
    if (m) m = this.side(this.ax, this.az, m, this.bx, this.bz, 2, z0);
    if (m) m = this.side(this.bx, this.bz, m, this.ax, this.az, 3, z1);
    return m;
  }

  /** (ax, az) cut along a square's NW-SE diagonal (side 1 north-east of it, -1 south-west), into (bx, bz): the count kept. */
  diagonal(m: number, side: number, sx: number, sz: number): number {
    const [x, z, ox, oz] = [this.ax, this.az, this.bx, this.bz];
    let k = 0;
    for (let i = 0; i < m; i++) {
      const j = i + 1 === m ? 0 : i + 1;
      const da = side * (x[i]! - sx - (z[i]! - sz));
      const db = side * (x[j]! - sx - (z[j]! - sz));
      if (da >= 0) {
        ox[k] = x[i]!;
        oz[k++] = z[i]!;
      }
      if (da >= 0 !== db >= 0) {
        const t = da / (da - db);
        ox[k] = x[i]! + (x[j]! - x[i]!) * t;
        oz[k++] = z[i]! + (z[j]! - z[i]!) * t;
      }
    }
    return k < 3 ? 0 : k;
  }

  /** Keeps (ax, az)'s first m points as the next run, with its cell box. */
  keep(m: number, i0: number, i1: number, j0: number, j1: number): void {
    const q = this.count++;
    if (q >= this.start.length) {
      const grow = <T extends Int32Array>(a: T, n: number): T => {
        const b = new Int32Array(n) as T;
        b.set(a);
        return b;
      };
      this.start = grow(this.start, this.start.length * 2);
      this.size = grow(this.size, this.size.length * 2);
      this.boxes = grow(this.boxes, this.boxes.length * 2);
    }
    const at = q ? this.start[q - 1]! + this.size[q - 1]! : 0;
    if (at + m > this.px.length) {
      const [x, z] = [new Float64Array(this.px.length * 2), new Float64Array(this.pz.length * 2)];
      x.set(this.px);
      z.set(this.pz);
      this.px = x;
      this.pz = z;
    }
    for (let v = 0; v < m; v++) {
      this.px[at + v] = this.ax[v]!;
      this.pz[at + v] = this.az[v]!;
    }
    this.start[q] = at;
    this.size[q] = m;
    this.boxes[q * 4] = i0;
    this.boxes[q * 4 + 1] = i1;
    this.boxes[q * 4 + 2] = j0;
    this.boxes[q * 4 + 3] = j1;
  }
}

/** squarePieces on the run q kept in `f` (flat buffers, the same pieces point for point), each piece to `out`. */
function flatSquarePieces(f: FlatClip, q: number, h: Float32Array, n: number, x0: number, z0: number, s: number, si: number, sj: number, k: number, out: FlatOut): void {
  const [sx, sz] = [x0 + si * s, z0 + sj * s];
  const at = f.start[q]!;
  const m0 = f.size[q]!;
  for (let v = 0; v < m0; v++) {
    f.ax[v] = f.px[at + v]!;
    f.az[v] = f.pz[at + v]!;
  }
  const m = f.toBox(m0, sx, sx + k * s, sz, sz + k * s);
  if (m < 3 || Math.abs(flatArea2(f.ax, f.az, m)) < 1e-6) return;
  for (let side = 1; side >= -1; side -= 2) {
    const c = f.diagonal(m, side, sx, sz);
    if (c < 3 || Math.abs(flatArea2(f.bx, f.bz, c)) < 1e-6) continue;
    for (let v = 0; v < c; v++) f.ys[v] = sampleTile(h, n, Math.min(si + k, Math.max(si, (f.bx[v]! - x0) / s)), Math.min(sj + k, Math.max(sj, (f.bz[v]! - z0) / s)));
    out(f.bx, f.bz, f.ys, c);
  }
}

/** Whether (x, z) is inside the closed loops of `edges` (pairs of points, flat [ax, az, bx, bz] runs): crossings parity. */
function insideEdges(edges: readonly number[], x: number, z: number): boolean {
  let inside = false;
  for (let e = 0; e < edges.length; e += 4) {
    const [ax, az, bx, bz] = [edges[e]!, edges[e + 1]!, edges[e + 2]!, edges[e + 3]!];
    if (az > z !== bz > z && x < ax + ((z - az) * (bx - ax)) / (bz - az)) inside = !inside;
  }
  return inside;
}

/**
 * A flat triangle mesh (points x, z; triangles wound alike, vertices shared) laid on the field as cutOnField lays each of
 * its triangles, in far fewer pieces: a leaf square wholly inside the mesh is its two planes whole (two triangles), and
 * only the squares its outline (edges of one triangle) crosses are cut from its triangles. The surface is the same.
 */
function cutMesh(field: MiamiGroundField, n: number, pts: readonly Pt[], tris: ArrayLike<number>, emit: Emit, scratch: GroundCutScratch = {}): void {
  // The outline: edges used by one triangle (an edge used twice either way round is inside).
  const uses = new Map<number, number>();
  const nv = pts.length;
  let sign = 0;
  for (let t = 0; t < tris.length; t += 3) {
    const [i0, i1, i2] = [tris[t]!, tris[t + 1]!, tris[t + 2]!];
    if (!sign) {
      const [p, q, r] = [pts[i0]!, pts[i1]!, pts[i2]!];
      sign = Math.sign(p[0] * q[1] - q[0] * p[1] + q[0] * r[1] - r[0] * q[1] + r[0] * p[1] - p[0] * r[1]);
    }
    for (let k = 0; k < 3; k++) {
      const a = k === 0 ? i0 : k === 1 ? i1 : i2;
      const b = k === 0 ? i1 : k === 1 ? i2 : i0;
      const key = Math.min(a, b) * nv + Math.max(a, b);
      uses.set(key, (uses.get(key) ?? 0) + 1);
    }
  }
  const edges: number[] = [];
  let [west, east, north, south] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const [key, u] of uses) {
    if (u !== 1) continue;
    const [a, b] = [pts[Math.floor(key / nv)]!, pts[key % nv]!];
    edges.push(a[0], a[1], b[0], b[1]);
  }
  for (let v = 0; v < nv; v++) {
    const x = pts[v]![0];
    const z = pts[v]![1];
    if (x < west) west = x;
    if (x > east) east = x;
    if (z < north) north = z;
    if (z > south) south = z;
  }
  // Per cell stamps, kept by the caller from one cut to the next (a cell is crossed, or inside, when it holds this
  // cut's stamp; outside when it holds its negative), so nothing the size of a tile is made or cleared a cut.
  if (!scratch.crossed || scratch.crossed.length !== n * n) {
    scratch.crossed = new Uint32Array(n * n);
    scratch.inside = new Int32Array(n * n);
    scratch.stack = new Int32Array(n * n);
    scratch.stamp = 0;
  }
  const crossed = scratch.crossed;
  const inside = scratch.inside!;
  const stack = scratch.stack!;
  const tri3 = scratch.tri;
  const flat = (scratch.flat ??= new FlatClip()) as FlatClip;
  // A cut piece to the caller: its sink's flat buffers, or arrays for an emit alone.
  const out: FlatOut =
    scratch.poly ??
    ((xs, zs, ys, m) => {
      const piece: [number, number][] = [];
      const hs: number[] = [];
      for (let v = 0; v < m; v++) {
        piece.push([xs[v]!, zs[v]!]);
        hs.push(ys[v]!);
      }
      emit(piece, hs);
    });
  const tri = (t: number): Pt[] => [pts[tris[t]!]!, pts[tris[t + 1]!]!, pts[tris[t + 2]!]!];
  const s = field.step;
  const eps = 1e-3;
  const [lo, hi] = [tileAt(west, north), tileAt(east, south)];
  for (let tx = lo.tx; tx <= hi.tx; tx++) {
    for (let tz = lo.tz; tz <= hi.tz; tz++) {
      const [x0, z0] = [tx * MIAMI_TILE, tz * MIAMI_TILE];
      const key = tileKey(tx, tz);
      const h = field.tiles.get(key);
      if (!h) {
        // Off the field: the triangles at the datum, clipped to the tile.
        for (let t = 0; t < tris.length; t += 3) {
          const inTile = clipToBox(tri(t), x0, x0 + MIAMI_TILE, z0, z0 + MIAMI_TILE);
          if (inTile.length >= 3 && Math.abs(area2(inTile)) >= 1e-6) emit(inTile, inTile.map(() => MIAMI_GROUND_DATUM));
        }
        continue;
      }
      const lv = field.leaves?.get(key);
      const size = (c: number) => (lv ? 1 << lv[c]! : 1);
      const origin = (i: number, j: number) => {
        const k = size(j * n + i);
        return (j - (j % k)) * n + (i - (i % k));
      };
      // The cells under the mesh's box in this tile: nothing outside it is inside the mesh, so nothing past it is walked
      // (a zone's ground piece is a small part of its tile).
      const ci0 = Math.max(0, Math.floor((west - x0) / s));
      const ci1 = Math.min(n - 1, Math.floor((east - x0) / s));
      const cj0 = Math.max(0, Math.floor((north - z0) / s));
      const cj1 = Math.min(n - 1, Math.floor((south - z0) / s));
      // Squares the outline crosses (every cell each edge touches, a millimetre wide): stamped with this tile's stamp.
      // (Wrapped long before 2^31 cuts: the arrays are made again.)
      const st = (scratch.stamp = (scratch.stamp ?? 0) + 1);
      if (st >= 0x7fffffff) {
        crossed.fill(0);
        inside.fill(0);
        scratch.stamp = 1;
      }
      const stamp = scratch.stamp;
      const isCrossed = (c: number) => crossed[c] === stamp;
      for (let e = 0; e < edges.length; e += 4) {
        const [ax, az, bx, bz] = [edges[e]!, edges[e + 1]!, edges[e + 2]!, edges[e + 3]!];
        const [ex0, ex1] = [Math.min(ax, bx), Math.max(ax, bx)];
        if (ex1 < x0 - eps || ex0 > x0 + MIAMI_TILE + eps || Math.max(az, bz) < z0 - eps || Math.min(az, bz) > z0 + MIAMI_TILE + eps) continue;
        // (An edge along the tile's own border, where a mesh cut at the tile ends, crosses nothing in it: clipToBox cuts there.)
        if ((Math.abs(ax - bx) < eps && (Math.abs(ax - x0) < eps || Math.abs(ax - x0 - MIAMI_TILE) < eps)) || (Math.abs(az - bz) < eps && (Math.abs(az - z0) < eps || Math.abs(az - z0 - MIAMI_TILE) < eps))) continue;
        const zAt = (x: number) => (bx === ax ? az : az + ((x - ax) * (bz - az)) / (bx - ax));
        const i0 = Math.max(0, Math.floor((ex0 - eps - x0) / s));
        const i1 = Math.min(n - 1, Math.floor((ex1 + eps - x0) / s));
        for (let i = i0; i <= i1; i++) {
          const xa = Math.min(ex1, Math.max(ex0, x0 + i * s));
          const xb = Math.min(ex1, Math.max(ex0, x0 + (i + 1) * s));
          const [za, zb] = bx === ax ? [az, bz] : [zAt(xa), zAt(xb)];
          const j0 = Math.max(0, Math.floor((Math.min(za, zb) - eps - z0) / s));
          const j1 = Math.min(n - 1, Math.floor((Math.max(za, zb) + eps - z0) / s));
          for (let j = j0; j <= j1; j++) crossed[origin(i, j)] = stamp;
        }
      }
      // The cells of uncrossed squares in connected runs, each wholly in or out: one point of each tells which. (Typed
      // arrays and no tuples in the fill: it runs on every cell of the tile, in the server's tick as a zone wakes.)
      // (A cell is blocked when its square is crossed; inside holds +stamp or -stamp once visited.)
      const blocked = (c: number) => isCrossed(origin(c % n, (c / n) | 0));
      const seen = (c: number) => inside[c] === stamp || inside[c] === -stamp;
      for (let c0 = cj0 * n + ci0; c0 <= cj1 * n + ci1; c0++) {
        if (c0 % n < ci0 || c0 % n > ci1 || seen(c0) || blocked(c0)) continue;
        const mark = insideEdges(edges, x0 + ((c0 % n) + 0.5) * s, z0 + (((c0 / n) | 0) + 0.5) * s) ? stamp : -stamp;
        inside[c0] = mark;
        let top = 0;
        stack[top++] = c0;
        while (top) {
          const c = stack[--top]!;
          const i = c % n;
          const j = (c / n) | 0;
          for (let q = 0; q < 4; q++) {
            if ((q === 0 && i >= ci1) || (q === 1 && i <= ci0) || (q === 2 && j >= cj1) || (q === 3 && j <= cj0)) continue;
            const d = q === 0 ? c + 1 : q === 1 ? c - 1 : q === 2 ? c + n : c - n;
            if (seen(d) || blocked(d)) continue;
            inside[d] = mark;
            stack[top++] = d;
          }
        }
      }
      // Whole squares inside: their two planes, wound as the triangles are.
      const r = n + 1;
      for (let j = cj0; j <= cj1; j++) {
        for (let i = ci0; i <= ci1; i++) {
          const c = j * n + i;
          if (origin(i, j) !== c || isCrossed(c) || inside[c] !== stamp) continue;
          const k = size(c);
          const [ax, az, bx, bz] = [x0 + i * s, z0 + j * s, x0 + (i + k) * s, z0 + (j + k) * s];
          const [ha, hb, hc, hd] = [h[j * r + i]!, h[j * r + i + k]!, h[(j + k) * r + i]!, h[(j + k) * r + i + k]!];
          // (x, z) north-east then south-west of the diagonal; area2 of each is positive as written.
          if (tri3) {
            // (The same two triangles, point for point, with no arrays: a scratch's sink.)
            if (sign >= 0) {
              tri3(ax, az, ha, bx, az, hb, bx, bz, hd);
              tri3(ax, az, ha, bx, bz, hd, ax, bz, hc);
            } else {
              tri3(ax, az, ha, bx, bz, hd, bx, az, hb);
              tri3(ax, az, ha, ax, bz, hc, bx, bz, hd);
            }
          } else if (sign >= 0) {
            emit([[ax, az], [bx, az], [bx, bz]], [ha, hb, hd]);
            emit([[ax, az], [bx, bz], [ax, bz]], [ha, hd, hc]);
          } else {
            emit([[ax, az], [bx, bz], [bx, az]], [ha, hd, hb]);
            emit([[ax, az], [ax, bz], [bx, bz]], [ha, hc, hd]);
          }
        }
      }
      // Crossed squares: cut from the triangles over them (each triangle clipped to the tile once, then matched to the
      // crossed squares its cells reach: a long sliver of a coast's triangulation spans the tile, so walking every cell
      // of each triangle's box cost a server tick tens of milliseconds a piece).
      // (In flat buffers, FlatClip: the same clips as clipToBox and clipHalf, point for point, with no arrays a piece.)
      flat.count = 0;
      for (let t = 0; t < tris.length; t += 3) {
        const a = flat.ax;
        const b = flat.az;
        for (let v = 0; v < 3; v++) {
          a[v] = pts[tris[t + v]!]![0];
          b[v] = pts[tris[t + v]!]![1];
        }
        const m = flat.toBox(3, x0, x0 + MIAMI_TILE, z0, z0 + MIAMI_TILE);
        if (m < 3 || Math.abs(flatArea2(flat.ax, flat.az, m)) < 1e-6) continue;
        let [w, e, no, so] = [Infinity, -Infinity, Infinity, -Infinity];
        for (let v = 0; v < m; v++) {
          const [x, z] = [flat.ax[v]!, flat.az[v]!];
          if (x < w) w = x;
          if (x > e) e = x;
          if (z < no) no = z;
          if (z > so) so = z;
        }
        flat.keep(m, Math.max(0, Math.floor((w - x0) / s)), Math.min(n - 1, Math.floor((e - x0) / s)), Math.max(0, Math.floor((no - z0) / s)), Math.min(n - 1, Math.floor((so - z0) / s)));
      }
      for (let c = 0; c < n * n; c++) {
        if (!isCrossed(c)) continue;
        const k = size(c);
        // (A crossed square is one an edge of this mesh touches: in or round its box.)
        const si = c % n;
        const sj = Math.floor(c / n);
        const bx = flat.boxes;
        for (let q = 0; q < flat.count; q++) {
          if (bx[q * 4]! <= si + k - 1 && bx[q * 4 + 1]! >= si && bx[q * 4 + 2]! <= sj + k - 1 && bx[q * 4 + 3]! >= sj) flatSquarePieces(flat, q, h, n, x0, z0, s, si, sj, k, out);
        }
      }
    }
  }
}

function cutOnField(field: MiamiGroundField, n: number, poly: readonly Pt[], emit: (pts: readonly Pt[], ys: readonly number[]) => void): void {
  let [west, east, north, south] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const [x, z] of poly) [west, east, north, south] = [Math.min(west, x), Math.max(east, x), Math.min(north, z), Math.max(south, z)];
  if (!groundFieldTouches(field, west, east, north, south)) {
    emit(poly, poly.map(() => MIAMI_GROUND_DATUM));
    return;
  }
  const a = tileAt(west, north);
  const b = tileAt(east, south);
  const s = field.step;
  for (let tx = a.tx; tx <= b.tx; tx++) {
    for (let tz = a.tz; tz <= b.tz; tz++) {
      const [x0, z0] = [tx * MIAMI_TILE, tz * MIAMI_TILE];
      const inTile = clipToBox(poly, x0, x0 + MIAMI_TILE, z0, z0 + MIAMI_TILE);
      if (inTile.length < 3 || Math.abs(area2(inTile)) < 1e-6) continue;
      const key = tileKey(tx, tz);
      const h = field.tiles.get(key);
      if (!h) {
        emit(inTile, inTile.map(() => MIAMI_GROUND_DATUM));
        continue;
      }
      const lv = field.leaves?.get(key);
      let [w, e, no, so] = [Infinity, -Infinity, Infinity, -Infinity];
      for (const [x, z] of inTile) [w, e, no, so] = [Math.min(w, x), Math.max(e, x), Math.min(no, z), Math.max(so, z)];
      const [i0, i1] = [Math.max(0, Math.floor((w - x0) / s)), Math.min(n - 1, Math.floor((e - x0) / s))];
      const [j0, j1] = [Math.max(0, Math.floor((no - z0) / s)), Math.min(n - 1, Math.floor((so - z0) / s))];
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          // The square this cell lies in: visit it once, from its first cell inside the range.
          const k = lv ? 1 << lv[j * n + i]! : 1;
          const [si, sj] = [i - (i % k), j - (j % k)];
          if (i !== Math.max(si, i0) || j !== Math.max(sj, j0)) continue;
          squarePieces(inTile, h, n, x0, z0, s, si, sj, k, emit);
        }
      }
    }
  }
}

/**
 * A test field (the client's `?groundtest`, F3's screenshot): a hill `rise` m high on the tile holding Ocean Drive at 8th
 * Street, at the datum round all four of its edges, sampled every 4 m. Never shipped: the drawn ground, streets and
 * buildings stand on it; the server's ground doesn't.
 */
export function miamiTestHill(rise = 2): MiamiGroundField {
  const at = miamiToWorld(80, -335);
  const { tx, tz } = tileAt(at.x, at.z);
  const step = 4;
  const n = MIAMI_TILE / step;
  const h = new Float32Array((n + 1) * (n + 1));
  const tent = (k: number) => 1 - Math.abs((2 * k) / n - 1);
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) h[j * (n + 1) + i] = rise * tent(i) * tent(j);
  return makeGroundField(step, new Map([[tileKey(tx, tz), h]]));
}
