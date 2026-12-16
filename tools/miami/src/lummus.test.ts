/**
 * Lummus Park and its beach (#1446): the palm clumps and dune sea grape (street-trees.ts `lummusTrees`) and the beach
 * dressing (lummus.ts, shipped as lummus-data.ts). The shipped file is the placement's output, and the placement keeps
 * the ticket's rules: palms only on the park's lawn and off its paths, sea grape and dune grass only on the OSM dune,
 * an open walkover with a shower and path lamps at every numbered-street access, concessions on the sand.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { miamiToLocal } from '../../../packages/shared/src/world/miami/frame';
import { LUMMUS_DRESS, lummusDressing, type LummusArea, type LummusXZ } from '../../../packages/shared/src/world/miami/lummus';
import { LUMMUS_DRESSING } from '../../../packages/shared/src/world/miami/lummus-data';
import { LUMMUS_PLANTING, miamiTreePoses } from '../../../packages/shared/src/world/miami/street-trees';
import { formatLummus, LUMMUS_DATA_FILE, lummusInput } from './lummus';
import { streetTreesInput } from './street-trees';

const input = lummusInput();
const trees = miamiTreePoses(streetTreesInput());
const local = trees.filter((t) => t.source === 'lummus').map((t) => ({ ...t, ...miamiToLocal(t.x, t.z) }));
const palms = local.filter((t) => t.species === 'coconut');
const grapes = local.filter((t) => t.species === 'seagrape');

function inRing(r: readonly LummusXZ[], x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, zi] = r[i]!;
    const [xj, zj] = r[j]!;
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
const inArea = (a: LummusArea, x: number, z: number): boolean => inRing(a.outline, x, z) && !(a.holes ?? []).some((h) => inRing(h, x, z));
const inDune = (x: number, z: number, cls?: string): boolean => input.dune.some((a) => (!cls || a.class === cls) && inArea(a, x, z));
const segDist = (a: LummusXZ, b: LummusXZ, x: number, z: number): number => {
  const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
  const l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2)) : 0;
  return Math.hypot(a[0] + dx * t - x, a[1] + dz * t - z);
};
const pathEdge = (x: number, z: number): number => {
  let best = Infinity;
  for (const p of input.paths) for (let i = 1; i < p.points.length; i++) best = Math.min(best, segDist(p.points[i - 1]!, p.points[i]!, x, z) - p.widthM / 2);
  return best;
};
const rows = (a: readonly number[], n: number): number[][] => Array.from({ length: a.length / n }, (_, i) => a.slice(i * n, i * n + n));

describe('Lummus Park and the beach (#1446)', () => {
  it('ships exactly what the shared placement makes', () => {
    expect(readFileSync(LUMMUS_DATA_FILE, 'utf8')).toBe(formatLummus(lummusDressing(lummusInput())));
  });

  it('plants palm clumps only on the park lawn, clear of its paths, and the dune with sea grape only on its OSM polygons', () => {
    // Several hundred more coconut palms than the park's mapped ones, in clumps: most have a mate within 3.5 m.
    expect(palms.length).toBeGreaterThan(400);
    // (A mate may be the mapped palm the clump stands round.)
    const all = [...palms, ...trees.filter((t) => t.source === 'mapped').map((t) => miamiToLocal(t.x, t.z)).filter((t) => inRing(input.park, t.x, t.z))];
    const mated = palms.filter((p) => all.some((q) => q !== p && Math.hypot(q.x - p.x, q.z - p.z) < 3.5));
    expect(mated.length / palms.length).toBeGreaterThan(0.6);
    for (const p of palms) {
      expect(inRing(input.park, p.x, p.z), `${p.x},${p.z}`).toBe(true);
      expect(inDune(p.x, p.z)).toBe(false);
      expect(pathEdge(p.x, p.z)).toBeGreaterThanOrEqual(LUMMUS_PLANTING.pathClear - 0.1);
    }
    expect(grapes.length).toBeGreaterThan(1000);
    for (const g of grapes) {
      expect(inDune(g.x, g.z), `${g.x},${g.z}`).toBe(true);
      // The walkovers stay open (acceptance 9): no bush on or hard by one (1 m from the blockout's path edge, whose
      // simplified centrelines sit a few cm off streets.json's).
      expect(pathEdge(g.x, g.z)).toBeGreaterThanOrEqual(0.9);
    }
  });

  it('keeps the rack and open information shade at every numbered approach clear of travel lines and obstructions', () => {
    const rack = rows(LUMMUS_DRESSING.racks, 3);
    const kiosk = rows(LUMMUS_DRESSING.kiosks, 3);
    expect(input.entries).toHaveLength(11);
    expect(rack).toHaveLength(input.entries.length);
    expect(kiosk).toHaveLength(input.entries.length);
    const occupied: [number, number, number][] = [];
    for (const [i, { point }] of input.entries.entries()) {
      for (const [items, radius] of [[rack, 0.9], [kiosk, 2]] as const) {
        const [x, z] = items[i]! as [number, number, number];
        expect(inRing(input.park, x, z)).toBe(true);
        expect(inDune(x, z)).toBe(false);
        expect(Math.hypot(x - point[0], z - point[1])).toBeLessThan(24);
        let margin = Infinity;
        for (const route of input.routes) for (let k = 1; k < route.points.length; k++) {
          margin = Math.min(margin, segDist(route.points[k - 1]!, route.points[k]!, x, z) - route.widthM / 2);
        }
        expect(margin).toBeGreaterThanOrEqual(radius + 0.8);
        expect(input.obstacles.some(([a, b]) => Math.hypot(x - a, z - b) < radius + 1.5)).toBe(false);
        for (const [a, b, r] of occupied) expect(Math.hypot(x - a, z - b)).toBeGreaterThanOrEqual(radius + r + 1);
        occupied.push([x, z, radius]);
      }
    }
    expect(LUMMUS_DRESSING.walks).toHaveLength(4);
    for (const [width] of LUMMUS_DRESSING.walks) expect(width).toBe(2.5);
  });

  it('dresses every walkover (5th to 15th Street) with a shower on the sand and lamps at both ends', () => {
    const showers = rows(LUMMUS_DRESSING.showers, 3);
    // At least one walkover a block for the ten blocks.
    expect(showers.length).toBeGreaterThanOrEqual(11);
    for (const [x, z] of showers) expect(inDune(x!, z!)).toBe(false);
    const zs = showers.map((s) => s[1]!).sort((a, b) => a - b);
    // No stretch of the beach between 5th and 15th goes more than ~1.5 blocks without one.
    for (let i = 1; i < zs.length; i++) expect(zs[i]! - zs[i - 1]!).toBeLessThan(140);
    expect(LUMMUS_DRESSING.bollards.length / 2).toBeGreaterThanOrEqual(showers.length * 4);
  });

  it('grows dune grass only on the heath, and stands the concessions on open sand by the lifeguard stands', () => {
    const tufts = rows(LUMMUS_DRESSING.tufts, 4);
    expect(tufts.length).toBeGreaterThan(2000);
    for (const [x, z, size] of tufts) {
      expect(inDune(x!, z!, 'heath'), `${x},${z}`).toBe(true);
      expect(size).toBeGreaterThanOrEqual(LUMMUS_DRESS.tuftSize[0]);
      expect(pathEdge(x!, z!)).toBeGreaterThanOrEqual(LUMMUS_DRESS.tuftPathClear - 0.01);
    }
    const sets = rows(LUMMUS_DRESSING.sets, 4);
    expect(sets.length).toBeGreaterThan(60);
    for (const [x, z] of sets) {
      expect(inDune(x!, z!)).toBe(false);
      expect(inRing(input.park, x!, z!)).toBe(false);
      const stand = input.stations.reduce((b, s) => Math.min(b, Math.hypot(s.x - x!, s.z - z!)), Infinity);
      expect(stand).toBeLessThan(LUMMUS_DRESS.setGap + LUMMUS_DRESS.setPitch * LUMMUS_DRESS.setsPerSide + 10);
    }
  });
});
