import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { blockoutTiles, decodeBlockout, MASSING_FOOT } from '@game/shared/miami-blockout-code';
import { CITY_WITH_BASE, miamiBaseY, miamiGroundY, MIAMI_LANDS, MIAMI_TILE, tileOf } from '@game/shared';
import { miamiTestHill } from '@game/shared/miami-ground';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { MiamiBlockoutView } from './miami-blockout-view';
import { MiamiFar } from './miami-far';
import { miamiGround } from './miami-ground';

const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
const material = () => new THREE.MeshBasicNodeMaterial();
const materials = () => ({ asphalt: material(), paving: material(), grass: material(), sand: material(), massing: material() });
const field = miamiTestHill();
const [key] = [...field.tiles.keys()] as [number];
const { tx, tz } = tileOf(key);
const [X0, Z0] = [tx * MIAMI_TILE, tz * MIAMI_TILE];
/** Strictly inside the hill's tile (its edges are shared with the neighbours, at the datum either way). */
const inTile = (x: number, z: number) => x > X0 + 0.01 && x < X0 + MIAMI_TILE - 0.01 && z > Z0 + 0.01 && z < Z0 + MIAMI_TILE - 0.01;

/** Each vertex of the meshes `name` names in the group: (x, y, z). */
function vertices(group: THREE.Object3D, name: string, shown = false): [number, number, number][] {
  const out: [number, number, number][] = [];
  group.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || o.name !== name) return;
    const p = o.geometry.getAttribute('position');
    if (!shown) {
      for (let i = 0; i < p.count; i++) out.push([p.getX(i), p.getY(i), p.getZ(i)]);
      return;
    }
    // Only what's drawn: the corners of triangles that aren't hidden (three equal indices).
    const idx = o.geometry.index!;
    for (let t = 0; t < idx.count; t += 3) {
      const [a, b, c] = [idx.getX(t), idx.getX(t + 1), idx.getX(t + 2)];
      if (a === b && b === c) continue;
      for (const i of [a, b, c]) out.push([p.getX(i), p.getY(i), p.getZ(i)]);
    }
  });
  return out;
}

describe("Miami drawn on its one ground (F3 #1571, world/miami/ground.ts)", () => {
  it('lays the paving, streets, parks and massing on a test field, and draws as before with none', () => {
    // The ground: every paving vertex in the tile on the hill, a centimetre up.
    const parts = miamiGround(MIAMI_LANDS, CITY_WITH_BASE.lands, field);
    let paved = 0;
    let top = 0;
    for (const g of parts.paving) {
      const p = g.getAttribute('position');
      for (let i = 0; i < p.count; i++) {
        if (!inTile(p.getX(i), p.getZ(i))) continue;
        expect(p.getY(i) - 0.01).toBeCloseTo(miamiGroundY(p.getX(i), p.getZ(i), field), 3);
        top = Math.max(top, p.getY(i));
        paved++;
      }
    }
    expect(paved).toBeGreaterThan(500);
    expect(top).toBeGreaterThan(1.5);
    // Without a field: flat at a centimetre, as before.
    for (const g of miamiGround(MIAMI_LANDS, CITY_WITH_BASE.lands).paving) {
      const p = g.getAttribute('position');
      for (let i = 0; i < p.count; i += 7) expect(p.getY(i)).toBeCloseTo(0.01, 6);
    }

    // Streets and massing: the view on the field. Near the camera (NEAR_DETAIL) the streets lie on the ground, 5 cm up.
    const view = new MiamiBlockoutView(d, materials(), field);
    const [cx, cz] = [X0 + MIAMI_TILE / 2, Z0 + MIAMI_TILE / 2];
    for (let i = 0; i < 400; i++) view.update(cx, cz, Infinity);
    let streets = 0;
    for (const [x, y, z] of vertices(view.group, 'miami-streets', true)) {
      if (!inTile(x, z) || Math.hypot(x - cx, z - cz) > 60) continue;
      expect(y - 0.05).toBeCloseTo(miamiGroundY(x, z, field), 3);
      streets++;
    }
    expect(streets).toBeGreaterThan(100);
    // Every building of the tile: its walls' foot MASSING_FOOT under its base, the base under its ground.
    const buildings = blockoutTiles(d).get(key)!;
    let lowest = Infinity;
    for (const b of buildings) lowest = Math.min(lowest, miamiBaseY(d, b, field));
    const massing = vertices(view.group, 'miami-massing').filter(([x, , z]) => buildings.some((b) => near(b, x, z)));
    expect(massing.reduce((m, v) => Math.min(m, v[1]), Infinity)).toBeCloseTo(lowest + MASSING_FOOT, 3);
    view.dispose();

    // Farther off, the cheap ribbons: never under the ground (at their corners or anywhere inside), and close over it.
    const whole = new MiamiBlockoutView(d, materials(), field);
    whole.buildAll();
    let farSamples = 0;
    whole.group.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || (o.name !== 'miami-streets' && o.name !== 'miami-paths')) return;
      const p = o.geometry.getAttribute('position');
      const idx = o.geometry.index!;
      const lift = o.name === 'miami-streets' ? 0.05 : 0.035;
      for (let t = 0; t < idx.count; t += 3) {
        const [a, b, c] = [idx.getX(t), idx.getX(t + 1), idx.getX(t + 2)];
        if (!inTile(p.getX(a), p.getZ(a))) continue;
        for (const [u, v] of [[1 / 3, 1 / 3], [0.8, 0.1], [0.1, 0.8], [0.1, 0.1], [0.45, 0.45]] as const) {
          const at = (k: (i: number) => number) => k(a) * (1 - u - v) + k(b) * u + k(c) * v;
          const [x, y, z] = [at((i) => p.getX(i)), at((i) => p.getY(i)), at((i) => p.getZ(i))];
          const over = y - lift - miamiGroundY(x, z, field);
          expect(over).toBeGreaterThan(-1e-3);
          expect(over).toBeLessThan(0.4);
          farSamples++;
        }
      }
    });
    expect(farSamples).toBeGreaterThan(1000);
    whole.dispose();

    // With no field, the massing's foot is MASSING_FOOT (the ground at y 0).
    const flat = new MiamiBlockoutView(d, materials());
    flat.buildAll();
    const flatMassing = vertices(flat.group, 'miami-massing');
    expect(flatMassing.reduce((m, v) => Math.min(m, v[1]), Infinity)).toBe(MASSING_FOOT);
    flat.dispose();

    // The far proxy too.
    const far = new MiamiFar(d, MIAMI_LANDS, field);
    far.buildAll();
    far.dispose();
  });
  it('faces every street and path piece cut on the field up (none back-face culled, the paving under them showing through)', () => {
    // A piece cut along the ground's cells can start with three points in a line: wound from those it faced down at random
    // (#1908: pale paving patches through Ocean Drive's asphalt).
    const view = new MiamiBlockoutView(d, materials(), field);
    const [cx, cz] = [X0 + MIAMI_TILE / 2, Z0 + MIAMI_TILE / 2];
    for (let i = 0; i < 400; i++) view.update(cx, cz, Infinity);
    for (const name of ['miami-streets', 'miami-paths']) {
      let flat = 0;
      const down: number[][] = [];
      view.group.traverse((o) => {
        if (!(o instanceof THREE.Mesh) || o.name !== name) return;
        const p = o.geometry.getAttribute('position');
        const idx = o.geometry.index!;
        for (let t = 0; t < idx.count; t += 3) {
          const [a, b, c] = [idx.getX(t), idx.getX(t + 1), idx.getX(t + 2)];
          if (a === b && b === c) continue;
          // The pieces cut on the field: in the hill's tile, near the camera.
          if (!inTile(p.getX(a), p.getZ(a)) || Math.hypot(p.getX(a) - cx, p.getZ(a) - cz) > 100) continue;
          const ny = (p.getZ(b) - p.getZ(a)) * (p.getX(c) - p.getX(a)) - (p.getX(b) - p.getX(a)) * (p.getZ(c) - p.getZ(a));
          if (Math.abs(ny) < 1e-4) continue;
          flat++;
          if (ny < 0) down.push([p.getX(a), p.getZ(a)]);
        }
      });
      expect(flat, name).toBeGreaterThan(100);
      expect(down.slice(0, 5), name).toEqual([]);
    }
    view.dispose();
  });
});

/** Whether (x, z) is one of building b's corners. */
function near(b: number, x: number, z: number): boolean {
  for (let p = d.buildingPrism[b]!; p < d.buildingPrism[b + 1]!; p++) {
    const k = d.prismRing[p]!;
    for (let v = d.ringStart[k]!; v < d.ringStart[k + 1]!; v++) if (Math.abs(d.xz[v * 2]! - x) < 1e-3 && Math.abs(d.xz[v * 2 + 1]! - z) < 1e-3) return true;
  }
  return false;
}
