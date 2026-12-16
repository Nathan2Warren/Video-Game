import { expect, it } from 'vitest';
import { insideRing, ringDistance } from '../../../packages/shared/src/world/miami/deco-facade';
import { gymLocal, LUMMUS_GYM as gym } from '../../../packages/shared/src/world/miami/lummus-gym';
import { segDistance } from '../../../packages/shared/src/world/miami/street-lights';
import { readLocal, type Pt } from './data';

it('retains the two white structures at their 2023 aerial photo controls (#1533)', () => {
  // The 25 cm sample of NOAA tile 585000e2853000n starts at packet (42.60175, −534.23762).
  for (const [part, col, row] of [['arch', 395, 290], ['tree', 409, 350]] as const) {
    const p = gym.equipment.find(k => k.part === part)!;
    const { x, z } = gymLocal(p.u, p.v);
    expect(Math.hypot(x - (42.60175 + col / 4), z - (-534.23762 + row / 4))).toBeLessThan(0.25);
  }
});

it('keeps both exercise areas on the sand clear of Beachwalk paving, courts, trees and lamps (#1533)', () => {
  const land = readLocal<{ items: { osm?: string; class: string; outline: Pt[] }[] }>('landuse.json').items;
  const sand = land.find(a => a.osm === 'w1183524850' && a.class === 'sand')!.outline;
  const { halfWidth: w, halfDepth: d } = gym;
  const ways = readLocal<{ items: { widthM: number; points: Pt[] }[] }>('streets.json').items;
  const trees = readLocal<{ trees: Pt[] }>('street-trees.json').trees;
  const lamps = readLocal<{ lamps: Pt[] }>('street-lights.json').lamps;
  const radius = Math.hypot(w, d);
  for (const { u, v } of gym.pads) {
    const { x, z } = gymLocal(u, v);
    expect(insideRing(sand, x, z)).toBe(true);
    expect(ringDistance(sand, x, z)).toBeGreaterThan(radius);
    for (const lot of land.filter(a => a.class === 'pitch')) {
      expect(insideRing(lot.outline, x, z)).toBe(false);
      expect(ringDistance(lot.outline, x, z)).toBeGreaterThan(radius + 2);
    }
    for (const items of [trees, lamps]) {
      expect(items.some(([a, b]) => Math.hypot(x - a, z - b) < radius + 3)).toBe(false);
    }
    let nearest = Infinity;
    for (const { points, widthM } of ways) {
      for (let i = 1; i < points.length; i++) {
        const gap = segDistance(x, z, ...points[i - 1]!, ...points[i]!) - widthM / 2;
        nearest = Math.min(nearest, gap);
      }
    }
    expect(nearest).toBeGreaterThan(radius + 3);
    expect(nearest).toBeLessThan(23);
  }
});
