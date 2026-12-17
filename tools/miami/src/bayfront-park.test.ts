import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { readLocal } from './data';
import type { StreetTreesDoc } from './street-trees';
import { polygonInside } from '../../../packages/shared/src/world/block';
import { MIAMI_BLOCKOUT_DATA } from '../../../packages/shared/src/world/miami/blockout-data';
import { decodeBlockout, ringArea2 } from '../../../packages/shared/src/world/miami/blockout';
import {
  BASIN_RADIUS,
  BayfrontBuilder,
  BAYFRONT_BUILDINGS,
  BAYWALK,
  buildPark,
  PARK_PIERS,
  PEPPER,
  TORCH,
  type Plan,
} from '../../../packages/shared/src/world/miami/bayfront-park';
import { MIAMARINA_PIERS } from '../../../packages/shared/src/world/miami/marina-data';
import { miamiGroundY } from '../../../packages/shared/src/world/miami/ground';
import { shippedGround } from '../../../packages/shared/src/world/miami/shipped-ground.fixture';
import { miamiToLocal, miamiToWorld } from '../../../packages/shared/src/world/miami/frame';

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

  it('grades the southwest plaza into both walks without a trough (#2020)', () => {
    const field = shippedGround(resolve(import.meta.dirname, '../../../assets/miami/ground'));
    const height = (x: number, z: number) => {
      const p = miamiToWorld(x, z);
      return miamiGroundY(p.x, p.z, field);
    };
    // The two samples in the report used to differ by 3.5 m across continuous tile.
    expect(Math.abs(height(-5508, -80) - height(-5500, -80))).toBeLessThan(0.15);
    expect(height(-5504, -96) - height(-5496, -40)).toBeGreaterThan(3.5);
    // Check both axes on the actual paving, including the west and east forks.
    const { outline, holes } = item('r10091151');
    let samples = 0;
    for (let z = -94; z < -38; z++) {
      for (let x = -5536; x < -5468; x++) {
        if (!polygonInside(outline, x, z) || holes!.some((hole) => polygonInside(hole, x, z))) continue;
        const y = height(x, z);
        const slope = Math.hypot(height(x + 0.25, z) - y, height(x, z + 0.25) - y) / 0.25;
        expect(slope, `grade at ${x},${z}`).toBeLessThan(0.12);
        samples++;
      }
    }
    expect(samples).toBeGreaterThan(1500);
  });

  it('keeps the southwest junction open and retains the palms along its lawn (#2020)', () => {
    const { outline, holes } = item('r10091151');
    const trees = readLocal<StreetTreesDoc>('street-trees.json').trees.filter(
      ([x, z]) => x >= -5520 && x <= -5464 && z >= -96 && z <= -40,
    );
    const onTile = trees.filter(([x, z]) => polygonInside(outline, x, z) && !holes!.some((hole) => polygonInside(hole, x, z)));
    expect(onTile).toEqual([]);
    // Mapped row west of the crossing, and the generated palm south of the east walk.
    expect(trees.map((tree) => tree.slice(0, 2))).toEqual(expect.arrayContaining([
      [-5512.15, -82.65], [-5513.27, -75.74], [-5513.1, -70.47], [-5512.38, -66.74], [-5512.1, -62.18], [-5465.02, -66.75],
    ]));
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

  it('lights both edges of the centre aisle for every row and keeps the stage wash on the visible faces', () => {
    const left: number[] = [], right: number[] = [];
    const trunks = land.filter((o) => o.class === 'tree' && Math.hypot(o.point[0] + 5429.76, o.point[1] + 136.66) < 45);
    const deck: number[] = [], backdrop: number[] = [];
    for (const { xyz, colors, glow, finish } of b.batches.values()) {
      expect(glow.length).toBe(colors.length);
      for (let i = 0; i < colors.length; i++) {
        if (colors[i] === 0x373437) deck.push(glow[i]!);
        if (colors[i] === 0x171f26) backdrop.push(glow[i]!);
        if (colors[i] !== 0xffc683) continue;
        const p = miamiToLocal(xyz[3 * i]!, xyz[3 * i + 2]!);
        expect(trunks.some(({ point: [x, z] }) => Math.hypot(p.x - x, p.z - z) < 0.8)).toBe(false);
        const dx = p.x + 5429.76, dz = p.z + 136.66;
        const cross = (dx - dz) * Math.SQRT1_2;
        if (Math.abs(cross) > 2) continue;
        // The middle metre stays clear. The nearest seat pan begins at 0.78 m.
        expect(finish).toBe('stone');
        expect(glow[i]).toBeGreaterThan(0);
        expect(Math.abs(cross)).toBeGreaterThan(0.5);
        expect(Math.abs(cross)).toBeLessThan(0.72);
        (cross < 0 ? left : right).push(Math.hypot(dx, dz));
      }
    }
    expect(left).toHaveLength((10 + 12) * 4);
    expect(right).toHaveLength(left.length);
    left.sort((a, b) => a - b);
    right.sort((a, b) => a - b);
    left.forEach((r, i) => expect(right[i]).toBeCloseTo(r, 4));
    for (const panel of [deck, backdrop]) {
      expect(Math.min(...panel)).toBe(0);
      expect(Math.max(...panel)).toBeGreaterThan(1);
      expect(Math.max(...panel)).toBeLessThan(1.65); // truss work lights
      expect(panel.some((v) => v > 0.1 && v < 0.5)).toBe(true);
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

  it('keeps the green Baywalk seats and baskets off the mapped trunks and clear of the fountain approach', () => {
    const trees = land.filter((o) => o.class === 'tree' && o.point[0] > -5370 && o.point[0] < -5290);
    const { items } = readLocal<{ items: number[][] }>('street-furniture-poses.json');
    const nearby = items.filter(([x, z]) => x! > -5370 && x! < -5290 && z! > -50 && z! < 190);
    let clearance = Infinity, count = 0;
    for (const { xyz, colors } of b.batches.values()) {
      for (let i = 0; i < colors.length; i++) {
        if (colors[i] !== 0x23715a && colors[i] !== 0x39816a) continue;
        const { x, z } = miamiToLocal(xyz[i * 3]!, xyz[i * 3 + 2]!);
        const k = BAYWALK.findIndex((p) => p[1] > z);
        const [a, u] = BAYWALK[k - 1]!, [c, v] = BAYWALK[k]!;
        const bank = a + (c - a) * (z - u) / (v - u);
        clearance = Math.min(clearance, bank - x);
        expect(z < 56 || z > 90).toBe(true);
        expect(trees.some(({ point: [px, pz] }) => Math.hypot(px - x, pz - z) < 1.5)).toBe(false);
        expect(nearby.some(([px, pz]) => Math.hypot(px! - x, pz! - z) < 2)).toBe(false);
        count++;
      }
    }
    expect(count).toBeGreaterThan(0);
    expect(clearance).toBeGreaterThan(4.6);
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
