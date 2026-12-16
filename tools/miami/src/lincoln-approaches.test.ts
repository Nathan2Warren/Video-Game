import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BayfrontBuilder } from '../../../packages/shared/src/world/miami/bayfront-shapes';
import { decodeBlockout } from '../../../packages/shared/src/world/miami/blockout';
import { MIAMI_BLOCKOUT_DATA } from '../../../packages/shared/src/world/miami/blockout-data';
import { miamiToLocal } from '../../../packages/shared/src/world/miami/frame';
import { LINCOLN_EAST_CANOPIES } from '../../../packages/shared/src/world/miami/lincoln-east';
import { folly, signalSolids, LINCOLN_SIGNALS } from '../../../packages/shared/src/world/miami/lincoln-follies';
import { LINCOLN_OPEN, lincolnEast, lincolnParts } from '../../../packages/shared/src/world/miami/lincoln-site';
import { MIAMI_FURNITURE_KINDS } from '../../../packages/shared/src/world/miami/street-furniture';
import { MIAMI_DATA_DIR } from './data';

const data = decodeBlockout(MIAMI_BLOCKOUT_DATA);
const mall = lincolnEast(data);
const source = <T>(name: string): T => JSON.parse(readFileSync(join(MIAMI_DATA_DIR, name + '.json'), 'utf8')) as T;
const poses = source<{ items: [number, number, number, number, number, number][] }>('street-furniture-poses').items;

describe('Lincoln Road eastern approaches', () => {
  it.each([
    ['1039635591', 'bus-shelter', 68.5, -1768.3],
    ['1039635623', 'bus-stop-sign', 29.4, -1786.5],
  ] as const)('retains the surveyed stop %s and its shipped furniture pose', (node, kind, x, z) => {
    const stops = source<{ points: { id: string; kind: string; x: number; z: number }[] }>('street-furniture').points;
    const point = stops.find(p => p.id === 'osm-node-' + node)!;
    expect(point.kind).toBe(kind === 'bus-stop-sign' ? 'bus-stop' : 'bus-shelter');
    expect(Math.hypot(point.x - x, point.z - z)).toBeLessThan(0.5);
    expect(poses.filter(([u, v, , k]) => MIAMI_FURNITURE_KINDS[k] === kind && Math.hypot(u - point.x, v - point.z) < 0.5)).toHaveLength(1);
  });

  it('meets the survey exactly along the projecting cinema lobby and the recessed shopfront', () => {
    const lots = source<{ items: { id: string; outline: [number, number][] }[] }>('hero-footprints').items;
    const outline = lots.find(l => l.id === 'sb-w120105957')!.outline;
    const edge = [...outline.slice(12), ...outline.slice(0, 5)];
    expect(edge).toHaveLength(13);
    for (const [i, [x, z]] of edge.slice(1).entries()) {
      const [a, b] = edge[i]!;
      const joins = mall.paving.filter(r => r.some(([u, v], j) => {
        const [p, q] = r[(j + 1) % r.length]!;
        return u === x && v === z && p === a && q === b;
      }));
      expect(joins, 'theatre segment ' + i).toHaveLength(1);
    }
    const terrace = mall.tables.filter(t => t.x > -244 && t.x < -199);
    expect(terrace).toHaveLength(5);
    for (const t of terrace) {
      expect(t.z).toBeGreaterThan(-1777.52 + 2.5);
      expect(t.z).toBeLessThan(-1754);
    }
  });

  it('keeps both mast arms west of Collins and clear of the stop and lamp poles', () => {
    const b = new BayfrontBuilder(data, null, false);
    signalSolids(b);
    expect(LINCOLN_SIGNALS).toHaveLength(2);
    expect([...b.batches.values()].reduce((n, a) => n + a.indices.length, 0)).toBe(4 * 36);
    for (const { x, z } of LINCOLN_SIGNALS) {
      expect(Math.min(...poses.map(([u, v]) => Math.hypot(u - x, v - z)))).toBeGreaterThan(0.6);
      expect(Math.min(...mall.lamps.map(([u, v]) => Math.hypot(u - x, v - z)))).toBeGreaterThan(0.6);
    }
  });

  it('builds the curved plate and both columns from the very same vertices in the solid and the lit view', () => {
    expect(LINCOLN_EAST_CANOPIES).toHaveLength(7);
    for (const id of LINCOLN_EAST_CANOPIES) {
      expect(data.ids).toContain(id);
      expect(LINCOLN_OPEN.has(id)).toBe(true);
    }
    expect(mall.shades.length).toBeGreaterThanOrEqual(3);
    for (const shade of mall.shades) {
      const solid = new BayfrontBuilder(data, null, false);
      const visual = new BayfrontBuilder(data, null, true);
      folly(solid, shade);
      folly(visual, shade);
      const points = (b: BayfrontBuilder) => [...b.batches.values()].flatMap(batch => {
        const a: string[] = [];
        for (let i = 0; i < batch.xyz.length; i += 3) a.push(batch.xyz.slice(i, i + 3).join(','));
        return a;
      });
      const verts = new Set(points(solid));
      const display = new Set(points(visual));
      expect(verts.size).toBe((32 + 10 * 2) * 2);
      expect([...verts].every(v => display.has(v))).toBe(true);
      expect([...visual.batches.values()].some(a => a.glow.some(n => n > 0))).toBe(true);
    }
  });

  it('keeps every new static collider inside the slice with a unique key and a bounded mesh', () => {
    const all = lincolnParts(data, null);
    expect(new Set(all.map(p => p.key)).size).toBe(all.length);
    const east = all.filter(p => p.key <= -130000);
    expect(east.length).toBeGreaterThan(0);
    for (const part of east) {
      expect(part.triangles).toBeGreaterThan(0);
      expect(part.triangles).toBeLessThanOrEqual(200);
      const a = miamiToLocal(part.box.west, part.box.north);
      const b = miamiToLocal(part.box.east, part.box.south);
      expect(a.x).toBeGreaterThanOrEqual(-476);
      expect(b.x).toBeLessThanOrEqual(185);
      expect(a.z).toBeGreaterThanOrEqual(-1830);
      expect(b.z).toBeLessThanOrEqual(-1670);
    }
  });
});
