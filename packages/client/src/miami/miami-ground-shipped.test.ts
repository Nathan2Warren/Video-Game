import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CITY_WITH_BASE, miamiBaseY, miamiGroundY, MIAMI_LANDS } from '@game/shared';
import { decodeBlockout } from '@game/shared/miami-blockout-code';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { COAST_PIECES } from '../../../shared/src/world/miami/coast-data';
import { COAST_LANDINGS, MIAMI_CROSSINGS_DATA } from '../../../shared/src/world/miami/crossings-data';
import { provideMiamiCoast } from '../../../shared/src/world/miami/coast-provide';
import { crossingPose, decodeCrossings, miamiCrossings, roadY, sectionAt } from '../../../shared/src/world/miami/crossings';
import { shippedGround } from '../../../shared/src/world/miami/shipped-ground.fixture';
import { miamiGround } from './miami-ground';

/**
 * #1338 part 2: Miami drawn on its real ground. The paving is cut on the shipped field's own triangles, so a point
 * anywhere inside a drawn triangle is on the field (a centimetre up); every building's base is its lowest corner's
 * ground; and the bare earth under the MacArthur's bridges is the ground, never its deck (but at a few abutments).
 */
const repo = resolve(import.meta.dirname, '../../../..');
const field = shippedGround(resolve(repo, 'assets/miami/ground'));
provideMiamiCoast(COAST_PIECES, COAST_LANDINGS);
const AREAS = ['Miami Beach', 'Brickell', 'Downtown Miami', 'Brickell Key', 'Watson Island'] as const;

let seed = 5;
const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;

describe("Miami drawn on the shipped ground (#1338 part 2)", () => {
  it('lays the paving on the field: 1,000 random points inside its triangles in each area, on it to the millimetre', () => {
    const parts = miamiGround(MIAMI_LANDS, CITY_WITH_BASE.lands, field);
    // Every triangle, by the land whose box holds its centroid.
    const tris = new Map<string, [number, number, number, number, number, number, number, number, number][]>(AREAS.map((a) => [a, []]));
    const lands = AREAS.map((a) => MIAMI_LANDS.find((l) => l.name === a)!);
    for (const g of parts.paving) {
      const p = g.getAttribute('position');
      const idx = g.index;
      const n = idx ? idx.count : p.count;
      for (let t = 0; t < n; t += 3) {
        const [a, b, c] = idx ? [idx.getX(t), idx.getX(t + 1), idx.getX(t + 2)] : [t, t + 1, t + 2];
        const [cx, cz] = [(p.getX(a) + p.getX(b) + p.getX(c)) / 3, (p.getZ(a) + p.getZ(b) + p.getZ(c)) / 3];
        const k = lands.findIndex((l) => cx > l.west && cx < l.east && cz > l.north && cz < l.south);
        if (k >= 0) tris.get(AREAS[k]!)!.push([p.getX(a), p.getY(a), p.getZ(a), p.getX(b), p.getY(b), p.getZ(b), p.getX(c), p.getY(c), p.getZ(c)]);
      }
    }
    for (const area of AREAS) {
      const list = tris.get(area)!;
      expect(list.length, area).toBeGreaterThan(200);
      let worst = 0;
      for (let i = 0; i < 1000; i++) {
        const t = list[Math.floor(rnd() * list.length)]!;
        let [u, v] = [rnd(), rnd()];
        if (u + v > 1) [u, v] = [1 - u, 1 - v];
        const at = (k: number) => t[k]! * (1 - u - v) + t[k + 3]! * u + t[k + 6]! * v;
        const [x, y, z] = [at(0), at(1), at(2)];
        worst = Math.max(worst, Math.abs(y - 0.01 - miamiGroundY(x, z, field)));
      }
      expect(worst, area).toBeLessThan(2e-3);
    }
  });

  it("stands every building's base at its lowest corner's ground, so none floats or sinks on a slope", () => {
    const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
    const n = d.buildingPrism.length - 1;
    let checked = 0;
    for (let b = 0; b < n; b += 7) {
      const base = miamiBaseY(d, b, field);
      let lowest = Infinity;
      for (let p = d.buildingPrism[b]!; p < d.buildingPrism[b + 1]!; p++) {
        const k = d.prismRing[p]!;
        for (let v = d.ringStart[k]!; v < d.ringStart[k + 1]!; v++) lowest = Math.min(lowest, miamiGroundY(d.xz[v * 2]!, d.xz[v * 2 + 1]!, field));
      }
      expect(base).toBe(lowest);
      checked++;
    }
    expect(checked).toBeGreaterThan(1000);
  });

  it("keeps the MacArthur's deck out of the ground: the bare earth under its bridges is metres under the soffit", () => {
    const crossings = miamiCrossings(decodeCrossings(MIAMI_CROSSINGS_DATA));
    let samples = 0;
    const close: string[] = [];
    for (const id of ['macarthur-eb', 'macarthur-wb']) {
      const m = crossings.find((c) => c.data.id === id)!;
      const len = m.viaduct.s[m.viaduct.s.length - 1]!;
      for (let s = 0; s < len; s += 10) {
        if (sectionAt(m.data, s) !== 'bridge') continue;
        const p = crossingPose(m.viaduct, s);
        const soffit = roadY(m.data, s) - m.viaduct.depth;
        if (soffit < 3) continue;
        if (miamiGroundY(p.x, p.z, field) > soffit - 1) close.push(`${id} ${s}`);
        samples++;
      }
    }
    expect(samples).toBeGreaterThan(100);
    // Where the DEM's bare earth keeps an abutment's embankment under a bridge section's first metres (the downtown
    // end, two spots by Watson Island, docs/miami/approximations.md #1338 part 2): open, listed so none is added.
    expect(close).toEqual(['macarthur-eb 0', 'macarthur-eb 10', 'macarthur-eb 20', 'macarthur-eb 30', 'macarthur-eb 40', 'macarthur-eb 690', 'macarthur-wb 4290', 'macarthur-wb 5040', 'macarthur-wb 5390']);
  });
});
