import type { Land } from '../block';
import type { MiamiBathymetry } from './bathymetry';
import type { MiamiBlockout } from './blockout';
import { MIAMI_TILE, tileAt, tileKey } from './grid';

/** Miami's one ground height (F3 #1571, ARCHITECTURE.md section 3). Eager, so small: cutting is ground-mesh.ts (lazy). */

export const MIAMI_GROUND_DATUM = 0;

/**
 * Heights per 256 m tile (tileKey): (n + 1)² game-y samples (n = MIAMI_TILE / step) from the NW corner, two flat
 * triangles a cell (sampleTile); leaves: each cell's log2 square size, which `cut` follows. pending(key): tile to come.
 */
export interface MiamiGroundField {
  /** Live alongside the DEM so boat physics and the drawn bed share the survey, even between land tiles. */
  readonly bathymetry?: MiamiBathymetry | null;
  readonly step: number;
  readonly tiles: ReadonlyMap<number, Float32Array>;
  readonly leaves?: ReadonlyMap<number, Uint8Array>;
  readonly cut: (poly: readonly Pt[], emit: (pts: readonly Pt[], ys: readonly number[]) => void, tris?: ArrayLike<number>, scratch?: GroundCutScratch) => void;
  readonly pending?: (key: number) => boolean;
}

/**
 * Buffers a cut reuses (ground-mesh.ts cutMesh), so cutting ground pieces one after another makes next to no garbage:
 * a whole leaf square goes to `tri` (no arrays), the outline's squares to `emit`. Owned by its caller, never shared.
 */
export interface GroundCutScratch {
  /** Each whole triangle: three points' x, z and height. */
  tri?: (ax: number, az: number, ay: number, bx: number, bz: number, by: number, cx: number, cz: number, cy: number) => void;
  /** Per tile cell stamps (cutMesh): sized (MIAMI_TILE / step)², made by the cut on first use. */
  crossed?: Uint32Array;
  inside?: Int32Array;
  stack?: Int32Array;
  /** The stamp of the last cut (cells stamped with it are this cut's). */
  stamp?: number;
  /** Each cut piece as flat buffers (x, z, height, count): no arrays. */
  poly?: (xs: Float64Array, zs: Float64Array, ys: Float64Array, count: number) => void;
  /** The cut's own clipping buffers (ground-mesh.ts FlatClip), made on first use. */
  flat?: object;
}

/** A field a store fills (ground-store.ts): all pending, no cut, till its owner sets them. */
export interface LiveGroundField extends MiamiGroundField { bathymetry: MiamiBathymetry | null; tiles: Map<number, Float32Array>; leaves: Map<number, Uint8Array>; cut: MiamiGroundField['cut']; pending: (key: number) => boolean }
export const liveGroundField = (): LiveGroundField => ({ bathymetry: null, step: 4, tiles: new Map(), leaves: new Map(), cut: () => {}, pending: () => true });

/**
 * Keep outline getters live on terrain. Piled decks stand above the water at a fixed height.
 * Map pins, ladders, booths and the client match them to their ferry dock by identity.
 */
export const withMiamiGround = <T extends { lands: readonly Land[] }>(layout: T, field: MiamiGroundField): T => ({
  ...layout,
  lands: layout.lands.map((l): Land => (l.zone && !l.piled ? Object.create(l, { groundField: { value: field } }) : l)),
});

type Pt = readonly [number, number];

/** None ships: the real one is live (liveGroundField). */
export const MIAMI_GROUND_FIELD: MiamiGroundField | null = null;

/** Miami's ground at (x, z): the field's triangles, or the datum off its tiles. */
export function miamiGroundY(x: number, z: number, field: MiamiGroundField | null | undefined = MIAMI_GROUND_FIELD): number {
  if (!field) return MIAMI_GROUND_DATUM;
  const { tx, tz } = tileAt(x, z);
  const h = field.tiles.get(tileKey(tx, tz));
  return h ? sampleTile(h, MIAMI_TILE / field.step, (x - tx * MIAMI_TILE) / field.step, (z - tz * MIAMI_TILE) / field.step) : MIAMI_GROUND_DATUM;
}

/** A tile's heights (n cells a side) at (u, v) samples from its NW corner: on the cell's NE or SW triangle (split NW-SE). */
export function sampleTile(h: Float32Array, n: number, u: number, v: number): number {
  const i = Math.min(n - 1, Math.max(0, Math.floor(u)));
  const j = Math.min(n - 1, Math.max(0, Math.floor(v)));
  const fu = Math.min(1, Math.max(0, u - i));
  const fv = Math.min(1, Math.max(0, v - j));
  const r = n + 1;
  const a = h[j * r + i]!;
  const d = h[(j + 1) * r + i + 1]!;
  if (fu >= fv) {
    const b = h[j * r + i + 1]!;
    return a + (b - a) * fu + (d - b) * fv;
  }
  const c = h[(j + 1) * r + i]!;
  return a + (c - a) * fv + (d - c) * fu;
}

/** Whether the field has heights for a tile touching the box. */
export function groundFieldTouches(field: MiamiGroundField | null | undefined, west: number, east: number, north: number, south: number): boolean {
  if (!field?.tiles.size) return false;
  const [a, b] = [tileAt(west, north), tileAt(east, south)];
  for (let tx = a.tx; tx <= b.tx; tx++) for (let tz = a.tz; tz <= b.tz; tz++) if (field.tiles.has(tileKey(tx, tz))) return true;
  return false;
}

/** The field Miami's lands carry (Land.groundField), or the shipped one. */
export function groundFieldOf(lands: readonly { zone?: 'miami'; groundField?: MiamiGroundField | null }[]): MiamiGroundField | null {
  for (const l of lands) if (l.zone === 'miami' && l.groundField !== undefined) return l.groundField;
  return MIAMI_GROUND_FIELD;
}

/** A ground collider from points and triangles, about (cx, cz): flat off the field, else cut on it. */
export function groundMesh(field: MiamiGroundField | null | undefined, ring: readonly Pt[], tris: ArrayLike<number>, cx: number, cz: number, out?: GroundMeshBuffers): { vertices: Float32Array; indices: Uint32Array } {
  let [w, e, n, s] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const [x, z] of ring) [w, e, n, s] = [Math.min(w, x), Math.max(e, x), Math.min(n, z), Math.max(s, z)];
  if (!field || !groundFieldTouches(field, w, e, n, s)) {
    const vertices = new Float32Array(ring.length * 3);
    ring.forEach(([x, z], i) => vertices.set([x - cx, MIAMI_GROUND_DATUM, z - cz], i * 3));
    return { vertices, indices: tris instanceof Uint32Array ? tris : Uint32Array.from(tris) };
  }
  const b = out ?? new GroundMeshBuffers();
  b.start(cx, cz);
  field.cut(ring, b.emit, tris, b);
  return b.finish();
}

/**
 * The growing vertex and index buffers groundMesh writes a cut into, reused from one mesh to the next (its owner's: a
 * physics ZoneGroundMeshes), so only the finished mesh's two arrays are new: no per-triangle arrays or closures.
 */
export class GroundMeshBuffers implements GroundCutScratch {
  private pos = new Float32Array(3 * 1024);
  private idx = new Uint32Array(3 * 1024);
  private nv = 0;
  private ni = 0;
  private cx = 0;
  private cz = 0;
  crossed?: Uint32Array;
  inside?: Int32Array;
  stack?: Int32Array;
  stamp?: number;
  flat?: object;

  start(cx: number, cz: number): void {
    this.nv = this.ni = 0;
    this.cx = cx;
    this.cz = cz;
  }

  private room(verts: number, tris: number): void {
    if ((this.nv + verts) * 3 > this.pos.length) {
      const next = new Float32Array(Math.max(this.pos.length * 2, (this.nv + verts) * 3));
      next.set(this.pos.subarray(0, this.nv * 3));
      this.pos = next;
    }
    if (this.ni + tris * 3 > this.idx.length) {
      const next = new Uint32Array(Math.max(this.idx.length * 2, this.ni + tris * 3));
      next.set(this.idx.subarray(0, this.ni));
      this.idx = next;
    }
  }

  private vertex(x: number, y: number, z: number): void {
    const o = this.nv++ * 3;
    this.pos[o] = x - this.cx;
    this.pos[o + 1] = y;
    this.pos[o + 2] = z - this.cz;
  }

  /** A cut's piece (a convex polygon, each point's height): fanned from its first point. */
  readonly emit = (pts: readonly Pt[], ys: readonly number[]): void => {
    this.room(pts.length, pts.length - 2);
    const v0 = this.nv;
    for (let k = 0; k < pts.length; k++) this.vertex(pts[k]![0], ys[k]!, pts[k]![1]);
    for (let k = 1; k + 1 < pts.length; k++) {
      this.idx[this.ni++] = v0;
      this.idx[this.ni++] = v0 + k;
      this.idx[this.ni++] = v0 + k + 1;
    }
  };

  /** A cut's piece as flat buffers: fanned from its first point. */
  readonly poly = (xs: Float64Array, zs: Float64Array, ys: Float64Array, m: number): void => {
    this.room(m, m - 2);
    const v0 = this.nv;
    for (let k = 0; k < m; k++) this.vertex(xs[k]!, ys[k]!, zs[k]!);
    for (let k = 1; k + 1 < m; k++) {
      this.idx[this.ni++] = v0;
      this.idx[this.ni++] = v0 + k;
      this.idx[this.ni++] = v0 + k + 1;
    }
  };

  /** A whole triangle of the cut. */
  readonly tri = (ax: number, az: number, ay: number, bx: number, bz: number, by: number, qx: number, qz: number, qy: number): void => {
    this.room(3, 1);
    const v0 = this.nv;
    this.vertex(ax, ay, az);
    this.vertex(bx, by, bz);
    this.vertex(qx, qy, qz);
    this.idx[this.ni++] = v0;
    this.idx[this.ni++] = v0 + 1;
    this.idx[this.ni++] = v0 + 2;
  };

  /** The mesh written since start, in arrays of its own. */
  finish(): { vertices: Float32Array; indices: Uint32Array } {
    return { vertices: this.pos.slice(0, this.nv * 3), indices: this.idx.slice(0, this.ni) };
  }
}

/** A building's base (game y): the lowest ground under its footprints' corners (prisms stand on it). Never groundNavd88 or 0. */
export function miamiBaseY(d: Pick<MiamiBlockout, 'buildingPrism' | 'prismRing' | 'ringStart' | 'xz'>, b: number, field: MiamiGroundField | null | undefined = MIAMI_GROUND_FIELD): number {
  if (!field) return MIAMI_GROUND_DATUM;
  let base = Infinity;
  for (let p = d.buildingPrism[b]!; p < d.buildingPrism[b + 1]!; p++) {
    const k = d.prismRing[p]!;
    for (let v = d.ringStart[k]!; v < d.ringStart[k + 1]!; v++) base = Math.min(base, miamiGroundY(d.xz[v * 2]!, d.xz[v * 2 + 1]!, field));
  }
  return base === Infinity ? MIAMI_GROUND_DATUM : base;
}
