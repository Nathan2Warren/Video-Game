import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { readLocal } from './data';
import { polygonInside } from '../../../packages/shared/src/world/block';
import { MIAMI_BLOCKOUT_DATA } from '../../../packages/shared/src/world/miami/blockout-data';
import { decodeBlockout, ringArea2 } from '../../../packages/shared/src/world/miami/blockout';
import {
  BASIN_RADIUS,
  BayfrontBuilder,
  BAYFRONT_BUILDINGS,
  buildPark,
  PARK_PIERS,
  PEPPER,
  TORCH,
  type Plan,
} from '../../../packages/shared/src/world/miami/bayfront-park';
import { MIAMARINA_PIERS } from '../../../packages/shared/src/world/miami/marina-data';
import { miamiToLocal } from '../../../packages/shared/src/world/miami/frame';

type Use = { osm: string; outline: Plan[]; holes?: Plan[][]; points: Plan[]; point: Plan; class: string };
const land = readLocal<{ items: Use[] }>('landuse.json').items;
const item = (id: string) => land.find((row) => row.osm === id)!;
const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
const b = new BayfrontBuilder(d, null, true);
buildPark(b);

describe('Downtown park #1468', () => {
  it('uses the OSM park, all 383 existing tree instances, and no county polygons', () => {
    const outline = item('r17832054').outline;
    expect(outline.length).toBe(43);
    expect(Math.abs(Math.abs(ringArea2(outline)) / 2 - 117404)).toBeLessThan(1174);
    const trees = land.filter((row) => row.class === 'tree' && polygonInside(outline, ...row.point));
    expect(trees.length).toBe(383);
    const poses = readLocal<{ trees: number[][] }>('street-trees.json').trees;
    const mapped = new Set(trees.map((tree) => tree.point.join()));
    const present = poses.filter((row) => mapped.has(row.slice(0, 2).join()));
    expect(present.length).toBe(mapped.size);
    expect(new Set(present.map((row) => row.slice(0, 2).join()))).toEqual(mapped);
    expect(present.filter((row) => row[3]! < 2).length).toBeGreaterThan(250);
    for (const f of [
      'shared/src/world/miami/bayfront-park.ts',
      'shared/src/world/miami/bayfront-stages.ts',
      'client/src/miami/bayfront-park-view.ts',
    ]) {
      expect(readFileSync(resolve(import.meta.dirname, '../../../packages', f), 'utf8')).not.toMatch(/parks-beach|county|FPL Solar/i);
    }
  });

  it('keeps all geometry inside the slice and both buildings on their shipped outlines and LiDAR roofs', () => {
    for (const batch of b.batches.values()) {
      for (let i = 0; i < batch.xyz.length; i += 3) {
        const { x, z } = miamiToLocal(batch.xyz[i]!, batch.xyz[i + 2]!);
        if (x < -5680 || x > -5190 || z < -547 || z > 258) throw new Error('Outside slice ' + [x, z]);
      }
    }
    const src = readLocal<{ items: { id: string; outline: Plan[]; roofM: number }[] }>('buildings.json');
    for (const id of BAYFRONT_BUILDINGS) {
      const row = src.items.find((e) => e.id === id)!;
      const { ring, height } = b.building(id);
      expect(Math.abs(height - row.roofM)).toBeLessThan(0.5);
      expect(ring).toHaveLength(row.outline.length);
      for (const [x, z] of row.outline) expect(Math.min(...ring.map(([u, v]) => Math.hypot(x - u, z - v)))).toBeLessThan(0.5);
    }
  });

  it('covers nearly 400 feet of paved walk with two illuminated eaves clear of the mapped trunks', () => {
    const plaza = item('r10091151');
    const trees = land.filter((o) => o.class === 'tree' && Math.hypot(o.point[0] + 5429.76, o.point[1] + 136.66) < 82);
    let length = 0;
    for (const { xyz, colors, glow, finish } of b.batches.values()) {
      const at = (i: number): Plan => {
        const p = miamiToLocal(xyz[i * 3]!, xyz[i * 3 + 2]!);
        return [p.x, p.z];
      };
      // Each pair of inner and outer light strips brackets one span.
      let inner: Plan[] = [];
      for (let i = 0; i < colors.length; i++) {
        if (colors[i] !== 0x287aff) continue;
        expect(finish).toBe('stone');
        expect(glow[i]).toBeGreaterThan(0);
        const p = at(i), q = at(i + 1);
        i += 3;
        length += Math.hypot(q[0] - p[0], q[1] - p[1]) / 2;
        if (!inner.length) {
          inner = [p, q];
          continue;
        }
        const plan = [...inner, q, p];
        inner = [];
        const x = plan.reduce((sum, v) => sum + v[0], 0) / 4;
        const z = plan.reduce((sum, v) => sum + v[1], 0) / 4;
        expect(polygonInside(plaza.outline, x, z)).toBe(true);
        expect(plaza.holes!.some((hole) => polygonInside(hole, x, z))).toBe(false);
        expect(trees.some((tree) => polygonInside(plan, ...tree.point))).toBe(false);
      }
      expect(inner).toHaveLength(0);
    }
    expect(length).toBeGreaterThan(118);
    expect(length).toBeLessThan(122);
  });

  it('matches the mapped basin, the Torch monument and all seven piers with no duplicate marina deck', () => {
    for (const [x, z] of item('w587693059').outline) expect(Math.abs(Math.hypot(x - PEPPER[0], z - PEPPER[1]) - BASIN_RADIUS)).toBeLessThan(0.5);
    expect(Math.hypot(PEPPER[0] + 5370, PEPPER[1] - 63)).toBeLessThan(1);
    expect(TORCH).toEqual([-5589.08, -295.8]);
    expect(Object.keys(PARK_PIERS)).toHaveLength(6);
    for (const [id, points] of Object.entries(PARK_PIERS)) expect(points).toEqual(item(id).points);
    expect(MIAMARINA_PIERS.find(([id]) => id === 'w484563418')?.[2]).toEqual(item('w484563418').points);
  });
});
