import { miamiToLocal, miamiToWorld } from './frame';
import { prismCap, prismRings, ringArea2, type MiamiBlockout } from './blockout';
import { miamiBaseY, miamiGroundY, type MiamiGroundField } from './ground';
import { tileAt, tileKey, tileCentre } from './grid';
import type { BlockoutPart } from './blockout-physics';

export type Plan = [number, number];
export type Point3 = [number, number, number];
export type Finish = 'stone' | 'concrete' | 'timber';
export interface BayfrontBatch {
  tile: number;
  finish: Finish;
  xyz: number[];
  colors: number[];
  glow: number[];
  indices: number[];
}

/** Packet-local authoring, absolute game y. Both passes emit the very same faces.
 * The physics pass drops trim, paint and other non-solid details before allocating vertices. */
export class BayfrontBuilder {
  readonly batches = new Map<string, BayfrontBatch>();
  /** The foot is in world metres. Local -x points from the rail onto the walk. */
  readonly lamps: [x: number, y: number, z: number, yaw: number][] = [];
  /** Visual pass only. Exact triangles of the graded promenade for the lanterns' pools. */
  readonly walkPanels: [Point3, Point3, Point3, Point3][] = [];
  finish: Finish = 'stone';
  glow = 0;
  private owner: number | undefined;

  constructor(
    private readonly data: MiamiBlockout,
    private readonly field: MiamiGroundField | null,
    readonly visual: boolean
  ) {}

  ground(x: number, z: number): number {
    const p = miamiToWorld(x, z);
    return miamiGroundY(p.x, p.z, this.field);
  }

  /** Keep the entire building, including its projecting roof, on its shipped owner tile. */
  building(id: string) {
    const b = this.data.ids.indexOf(id);
    if (b < 0) throw new Error('Missing bayfront footprint ' + id);
    this.owner = this.data.buildingTile[b]!;
    const prism = this.data.buildingPrism[b]!;
    const rings = prismRings(this.data, prism).map((ring) =>
      ring.map(([x, z]): Plan => {
        const p = miamiToLocal(x, z);
        return [p.x, p.z];
      })
    );
    return { ring: rings[0]!, rings, height: this.data.prismTop[prism]!, base: miamiBaseY(this.data, b, this.field) };
  }

  site(): void {
    this.owner = undefined;
  }

  private batch(x: number, z: number): BayfrontBatch {
    const p = miamiToWorld(x, z);
    const t = tileAt(p.x, p.z);
    const tile = this.owner ?? tileKey(t.tx, t.tz);
    const finish = this.visual ? this.finish : 'stone';
    const key = tile + finish;
    let batch = this.batches.get(key);
    if (!batch) {
      batch = { tile, finish, xyz: [], colors: [], indices: [], glow: [] };
      this.batches.set(key, batch);
    }
    return batch;
  }

  /** A night wash can vary over a face. Otherwise the whole face takes the current glow. */
  face(points: Point3[], indices: readonly number[], color: number, solid = true, wash?: readonly number[]): void {
    if (!solid && !this.visual) return;
    const a = points[0]!;
    const batch = this.batch(a[0], a[2]);
    const offset = batch.xyz.length / 3;
    for (let i = 0; i < points.length; i++) {
      const [x, y, z] = points[i]!;
      const p = miamiToWorld(x, z);
      batch.xyz.push(p.x, y, p.z);
      if (this.visual) {
        batch.colors.push(color);
        batch.glow.push(wash?.[i] ?? this.glow);
      }
    }
    for (const i of indices) batch.indices.push(offset + i);
  }

  quad(a: Point3, b: Point3, c: Point3, d: Point3, color: number, solid = true, wash?: readonly [number, number, number, number]): void {
    this.face([a, b, c, d], [0, 1, 2, 0, 2, 3], color, solid, wash);
  }

  slab(ring: Plan[], bottom: number, top: number, color: number, solid = true): void {
    if (!solid && !this.visual) return;
    const outline = ringArea2(ring) > 0 ? ring : [...ring].reverse();
    const cap = prismCap([outline]);
    this.face(
      cap.ring.map(([x, z]) => [x, top, z]),
      cap.tris,
      color,
      solid
    );
    this.face(
      cap.ring.map(([x, z]) => [x, bottom, z]),
      [...cap.tris].reverse(),
      color,
      solid
    );
    for (let i = 0; i < outline.length; i++) {
      const [x, z] = outline[i]!;
      const [u, v] = outline[(i + 1) % outline.length]!;
      this.quad([x, bottom, z], [u, bottom, v], [u, top, v], [x, top, z], color, solid);
    }
  }

  box(
    x: number, y: number, z: number, width: number, height: number, depth: number, yaw: number, color: number,
    solid = true, bottom: 'closed' | 'covered' = 'closed'
  ): void {
    if (!solid && !this.visual) return;
    const c = Math.cos(yaw),
      s = Math.sin(yaw);
    const corners = (h: number): Point3[] =>
      [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ].map(([i, j]) => {
        const u = (i! * width) / 2,
          v = (j! * depth) / 2;
        return [x + u * c - v * s, h, z + u * s + v * c];
      });
    const lo = corners(y - height / 2),
      hi = corners(y + height / 2);
    this.quad(hi[0]!, hi[3]!, hi[2]!, hi[1]!, color, solid);
    if (solid || bottom === 'closed') this.quad(lo[0]!, lo[1]!, lo[2]!, lo[3]!, color, solid);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      this.quad(lo[i]!, lo[j]!, hi[j]!, hi[i]!, color, solid);
    }
  }

  beam(a: Plan, b: Plan, y: number, height: number, depth: number, color: number, solid = true): void {
    const dx = b[0] - a[0],
      dz = b[1] - a[1];
    this.box((a[0] + b[0]) / 2, y, (a[1] + b[1]) / 2, Math.hypot(dx, dz), height, depth, Math.atan2(dz, dx), color, solid);
  }
}

/** Negative key space between hotel parts and furniture cells. A cap of 200 triangles
 * keeps each Rapier upload inside the existing nearest-first zone fill. */
export function siteParts(b: BayfrontBuilder, firstKey: number): BlockoutPart[] {
  const parts: BlockoutPart[] = [];
  for (const { tile, xyz, indices } of b.batches.values()) {
    for (let i = 0; i < indices.length; i += 600) {
      const key = firstKey - parts.length;
      const run = indices.slice(i, i + 600);
      const start = Math.min(...run),
        end = Math.max(...run);
      const vertices = new Float32Array((end - start + 1) * 3);
      const box = { west: Infinity, east: -Infinity, north: Infinity, south: -Infinity };
      const { x, z } = tileCentre(tile);
      for (let k = start; k <= end; ++k) {
        const u = xyz[k * 3]!,
          v = xyz[k * 3 + 2]!;
        vertices.set([u - x, xyz[k * 3 + 1]!, v - z], (k - start) * 3);
        box.west = Math.min(box.west, u);
        box.east = Math.max(box.east, u);
        box.north = Math.min(box.north, v);
        box.south = Math.max(box.south, v);
      }
      const hero = { key, x, z, vertices, indices: Uint32Array.from(run, (n) => n - start) };
      parts.push({ key, tile, buildings: [], prisms: [], triangles: run.length / 3, box, hero });
    }
  }
  return parts;
}
