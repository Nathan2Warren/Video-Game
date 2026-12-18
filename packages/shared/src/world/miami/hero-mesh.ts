import type { ZoneFloor } from '../../physics';
import { tileCentre } from './grid';
import { prismCap, ringArea2 } from './blockout';
import type { BlockoutPart, ZoneMesh } from './blockout-physics';
import { HERO_FOOT, type HeroSolid } from './deco-facade';

/**
 * One triangle mesh of a hero's solids (deco-facade.ts heroColliders), its vertices from (ox, oz): each prism's walls,
 * its top (holes bridged in), and its underside where it doesn't stand on the ground (a canopy, a parapet on a roof).
 */
export function heroColliderMesh(solids: readonly HeroSolid[], key: number, ox: number, oz: number): ZoneMesh {
  const pos: number[] = [];
  const idx: number[] = [];
  const vertex = (x: number, y: number, z: number) => {
    pos.push(x - ox, y, z - oz);
    return pos.length / 3 - 1;
  };
  for (const s of solids) {
    // Outline counter-clockwise (x right, z up), holes the other way: the walls all wind outward.
    const rings = s.rings.map((r, k) => ((ringArea2(r) > 0) === (k === 0) ? r : [...r].reverse()));
    const head = s.topRing && (rings[0] === s.rings[0] ? s.topRing : [...s.topRing].reverse());
    for (const ring of rings) {
      const n = ring.length;
      const v0 = pos.length / 3;
      for (let i = 0; i < n; i++) {
        const [x, z] = ring[i]!, [tx, tz] = ring === rings[0] && head ? head[i]! : ring[i]!;
        vertex(x, s.y0, z);
        vertex(tx, s.y1, tz);
      }
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        idx.push(v0 + i * 2, v0 + j * 2, v0 + i * 2 + 1, v0 + i * 2 + 1, v0 + j * 2, v0 + j * 2 + 1);
      }
    }
    const foot = prismCap(rings);
    const levels = s.y0 > HERO_FOOT + 0.01 ? [s.y1, s.y0] : [s.y1];
    levels.forEach((y, l) => {
      const cap = l === 0 && head ? prismCap([head, ...rings.slice(1)]) : foot;
      const v0 = pos.length / 3;
      for (const [x, z] of cap.ring) vertex(x, y, z);
      for (let t = 0; t < cap.tris.length; t += 3) {
        const [a, b, c] = [v0 + cap.tris[t]!, v0 + cap.tris[t + 1]!, v0 + cap.tris[t + 2]!];
        // The underside faces down.
        if (l === 0) idx.push(a, b, c);
        else idx.push(a, c, b);
      }
    });
  }
  return { key, x: ox, z: oz, vertices: Float32Array.from(pos), indices: Uint32Array.from(idx) };
}

/**
 * The triangles a hero's part holds at most (a solid over it is a part of its own, the biggest a parapet ring of ~260):
 * like the blockout's parts (blockout-physics.ts PART_TRIANGLES), so adding one stays a fraction of a millisecond.
 */
const HERO_PART_TRIANGLES = 200;

/** Shared by facade records and City Centre, whose volumes come from the survey prisms. */
export function solidParts(heroId: string, tile: number, outline: NonNullable<BlockoutPart['outline']>,
  solids: readonly HeroSolid[], keyAt: (n: number) => number, floors?: (group: HeroSolid[]) => ZoneFloor[]): BlockoutPart[] {
  const { x, z } = tileCentre(tile);
  // Its solids in parts of about HERO_PART_TRIANGLES (in the record's order: the building, then its site), each with
  // the raised floors of its own solids.
  const groups: { solids: HeroSolid[]; triangles: number }[] = [];
  for (const s of solids) {
    const t = heroColliderMesh([s], 0, 0, 0).indices.length / 3;
    const last = groups.at(-1);
    if (last && last.triangles + t <= HERO_PART_TRIANGLES) {
      last.solids.push(s);
      last.triangles += t;
    } else groups.push({ solids: [s], triangles: t });
  }
  return groups.map((g, n): BlockoutPart => {
    const key = keyAt(n);
    const mesh = { ...heroColliderMesh(g.solids, key, x, z), floors: floors?.(g.solids) ?? [] };
    // Its plan box (the residency's distance), from the mesh: the deck and site reach past the footprint.
    const box = { west: Infinity, east: -Infinity, north: Infinity, south: -Infinity };
    for (let v = 0; v < mesh.vertices.length; v += 3) {
      const [vx, vz] = [mesh.vertices[v]! + x, mesh.vertices[v + 2]! + z];
      [box.west, box.east, box.north, box.south] = [Math.min(box.west, vx), Math.max(box.east, vx), Math.min(box.north, vz), Math.max(box.south, vz)];
    }
    return { key, tile, buildings: [], prisms: [], hero: mesh, heroId, outline, triangles: g.triangles, box };
  });
}
