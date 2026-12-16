import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { blockoutTiles, decodeBlockout, prismRings, ringArea2 } from '@game/shared/miami-blockout-code';
import { blockoutTileMesh } from '@game/shared/miami-blockout-physics';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { insideRing } from '@game/shared/miami-heroes';
import { SAIL_DIMENSIONS, SAIL_ID, sailPieces, type TowerEntry } from '@game/shared/miami-towers';
import { ShaftBuilder, ShaftDetailBuilder, shaftPrisms } from './shaft-kit';

const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
const b = d.ids.indexOf(SAIL_ID);
const ring = prismRings(d, d.buildingPrism[b]!)[0]!;
const entries: TowerEntry[] = JSON.parse(readFileSync(resolve(import.meta.dirname, '../../../../assets/miami/tower-table.json'), 'utf8')).towers;
const entry = entries.find((t) => t.id === SAIL_ID)!;
const shaft = entry.shafts![0]!;

/** Highest intersection with a vertical ray, rasterised triangle by triangle at 0.5 m spacing.
 * Ignore the lobby (separate podium kit) and vertical faces of decorative rails. */
function sample(heights: Map<number, number>, pos: ArrayLike<number>, idx: ArrayLike<number>) {
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i]! * 3, b = idx[i + 1]! * 3, c = idx[i + 2]! * 3;
    const x = pos[a]!, z = pos[a + 2]!, y = pos[a + 1]!;
    const u = pos[b]! - x, v = pos[b + 2]! - z, w = pos[c]! - x, h = pos[c + 2]! - z;
    const det = u * h - v * w;
    if (Math.abs(det) < 1e-7) continue;
    for (let px = Math.ceil((x + Math.min(0, u, w)) * 2); px <= (x + Math.max(0, u, w)) * 2; px++) {
      for (let pz = Math.ceil((z + Math.min(0, v, h)) * 2); pz <= (z + Math.max(0, v, h)) * 2; pz++) {
        const tx = px / 2 - x, tz = pz / 2 - z;
        const r = (tx * h - tz * w) / det, t = (tz * u - tx * v) / det;
        if (r < -1e-7 || t < -1e-7 || r + t > 1 + 1e-7) continue;
        const height = y + r * (pos[b + 1]! - y) + t * (pos[c + 1]! - y);
        const key = px * 100000 + pz;
        if (height > 7) heights.set(key, Math.max(heights.get(key) ?? 0, height));
      }
    }
  }
}

describe('river sail', () => {
  it('fits the real wedge, retreats toward the crown and never bridges a setback', () => {
    const parts = shaftPrisms(d, b, shaft);
    const floors = parts.filter((p) => !p.finish);
    expect(floors).toHaveLength(65);
    let tip = Infinity;
    for (const [i, p] of floors.entries()) {
      const r = p.rings[0]!;
      expect(p.topRing).toHaveLength(r.length);
      expect(ringArea2(r)).toBeGreaterThan(0);
      expect(r.every(([x, z]) => insideRing(ring, x, z))).toBe(true);
      const east = Math.max(...r.map(([x]) => x));
      expect(east).toBeLessThanOrEqual(tip + 0.001);
      tip = east;
      expect(p.levels).toEqual(i ? [p.from] : []);
      expect(p.depths!.every((d) => d >= 1.19 && d <= 2.41)).toBe(true);
      if (p.openTop) expect(p.topRing).toEqual(floors[i + 1]!.rings[0]);
    }
    expect(floors[54]!.from).toBeCloseTo(209.0084, 4);
    expect(floors[53]!.openTop).toBe(false);
    expect(floors[61]!.openTop).toBe(false);
    expect(Math.max(...parts.map((p) => p.top))).toBe(250.2);
    expect(Math.min(...floors[54]!.rings[0]!.map(([x]) => x))).toBeGreaterThan(Math.min(...floors[53]!.rings[0]!.map(([x]) => x)) + 35);
  });

  it('orients translated, rotated and reversed wedges from the broad end', () => {
    const wedge: [number, number][] = [[0, 0], [0, 50], [110, 15], [110, 5]];
    const a = sailPieces(wedge, SAIL_DIMENSIONS);
    const b = sailPieces(wedge.map(([x, z]): [number, number] => [200 - z, 300 + x]).reverse(), SAIL_DIMENSIONS);
    for (const i of [0, 32, 54, 64]) {
      expect(ringArea2(a[i]!.ring)).toBeCloseTo(ringArea2(b[i]!.ring), 5);
      expect(b[i]!.ring[0]![0]).toBeCloseTo(200 - a[i]!.ring[0]![1], 6);
    }
    expect(() => sailPieces([[0, 0], [0, 0], [0, 0]], SAIL_DIMENSIONS)).toThrow();
  });

  it('keeps outward unit normals continuous across the curved glass and stops at the deck trim', () => {
    const pieces = shaftPrisms(d, b, shaft);
    expect(pieces.filter((p) => p.finish).every((p) => !p.silvered)).toBe(true);
    const floors = pieces.filter((p) => !p.finish);
    for (const [k, p] of floors.entries()) {
      const { foot, head } = p.silvered!;
      const ring = p.rings[0]!;
      expect(foot).toHaveLength(ring.length);
      expect(foot.every((n, i) => {
        const [x, z] = ring[i]!, [u, v] = ring[(i + 1) % ring.length]!;
        return Math.abs(Math.hypot(...n) - 1) < 1e-6 && n[0]! * (v - z) - n[2]! * (u - x) > 0;
      })).toBe(true);
      if (p.openTop) expect(head).toEqual(floors[k + 1]!.silvered!.foot);
    }
  });

  it('matches the solid roof and slab heights of the rendered mesh on a half-metre grid', () => {
    const skin = new ShaftBuilder();
    skin.add(d, b, entry, 0);
    const detail = new ShaftDetailBuilder({});
    detail.add(d, b, entry, 0);
    const seen = new Map<number, number>(), solid = new Map<number, number>();
    const meshes = [skin.finish()!, detail.finish()!];
    for (const mesh of meshes) sample(seen, mesh.position, mesh.index);
    expect(meshes.reduce((sum, m) => sum + m.index.length / 3, 0)).toBeLessThan(60000);
    const [tile] = [...blockoutTiles(d)].find(([, ids]) => ids.includes(b))!;
    const mesh = blockoutTileMesh(d, tile, [b], undefined, null, 'resolved');
    const position = mesh.vertices.slice();
    for (let i = 0; i < position.length; i += 3) {
      position[i]! += mesh.x;
      position[i + 2]! += mesh.z;
    }
    sample(solid, position, mesh.indices);
    expect(seen.size).toBeGreaterThan(8000);
    const diff = Array.from(new Set([...seen.keys(), ...solid.keys()]), (k) => Math.abs((seen.get(k) ?? 0) - (solid.get(k) ?? 0)));
    expect(Math.max(...diff), `${diff.filter((e) => e > 0.3).length} rays over tolerance`).toBeLessThanOrEqual(0.3);
  });
});
