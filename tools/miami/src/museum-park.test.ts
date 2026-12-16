import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { decodeBlockout, prismRings } from '../../../packages/shared/src/world/miami/blockout.ts';
import { MIAMI_BLOCKOUT_DATA } from '../../../packages/shared/src/world/miami/blockout-data.ts';
import { miamiToWorld } from '../../../packages/shared/src/world/miami/frame.ts';
import {
  MUSEUM_PARK_BUILDING,
  PAMM_BAY_STAIR,
  PAMM_CANOPY_BOTTOM,
  PAMM_LENGTH,
  PAMM_PLINTH,
  PAMM_WIDTH,
  PAMM_ORIGIN,
  PAMM_U,
  PAMM_V,
  pammColumns,
  pammGardens,
  pammPrisms,
} from '../../../packages/shared/src/world/miami/museum-park.ts';
import { museumParkJson } from './museum-park.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
const b = d.ids.indexOf(MUSEUM_PARK_BUILDING);
const prisms = pammPrisms();

/** (u, v) in the museum's frame of a world point. */
const frameOf = (x: number, z: number): [number, number] => {
  const o = miamiToWorld(PAMM_ORIGIN[0], PAMM_ORIGIN[1]);
  const [dx, dz] = [x - o.x, z - o.z];
  return [dx * PAMM_U[0] + dz * PAMM_U[1], dx * PAMM_V[0] + dz * PAMM_V[1]];
};

describe('Pérez Art Museum prisms (#1475)', () => {
  it('assets/miami/museum-park.json is what the design writes (pnpm --filter @game/miami museum-park)', () => {
    expect(readFileSync(resolve(ROOT, 'assets/miami/museum-park.json'), 'utf8')).toBe(museumParkJson());
  });

  it('ends its building in the blockout, prism for prism (the drawing skips them by count)', () => {
    expect(b).toBeGreaterThanOrEqual(0);
    const first = d.buildingPrism[b + 1]! - prisms.length;
    expect(first).toBeGreaterThan(d.buildingPrism[b]!);
    prisms.forEach((p, i) => {
      const k = first + i;
      expect(d.prismTop[k]!).toBeCloseTo(p.top, 0.9);
      expect(Math.abs(d.prismBottom[k]! - p.bottom)).toBeLessThan(0.06);
      const ring = prismRings(d, k)[0]!;
      expect(ring.length).toBe(p.ring.length);
      p.ring.forEach(([x, z], j) => {
        const w = miamiToWorld(x, z);
        expect(Math.hypot(ring[j]![0] - w.x, ring[j]![1] - w.z)).toBeLessThan(0.12);
      });
    });
  });

  it('leaves nothing of the old slab under the canopy above the plinth (no stray walls on its stairs)', () => {
    const last = d.buildingPrism[b + 1]! - prisms.length;
    for (let k = d.buildingPrism[b]!; k < last; k++) {
      if (d.prismTop[k]! <= PAMM_PLINTH + 0.06) continue;
      for (const [x, z] of prismRings(d, k)[0]!) {
        const [u, v] = frameOf(x, z);
        const inside = u > 0.2 && u < PAMM_LENGTH - 0.2 && v > 0.2 && v < PAMM_WIDTH - 0.2;
        expect(inside, `prism ${k} vertex at u ${u.toFixed(1)}, v ${v.toFixed(1)}`).toBe(false);
      }
    }
  });

  it('can be walked: stairs within the step-up, headroom under the canopy and the gardens', () => {
    const steps = prisms.filter((p) => p.role.endsWith('-step')).map((p) => p.top);
    const bay = [PAMM_PLINTH, ...prisms.filter((p) => p.role === 'bay-step').map((p) => p.top)];
    const park = [PAMM_PLINTH, ...prisms.filter((p) => p.role === 'park-step').map((p) => p.top)];
    expect(steps.length).toBe(PAMM_BAY_STAIR.steps + park.length - 1);
    for (const run of [bay, park]) for (let i = 1; i < run.length; i++) expect(run[i - 1]! - run[i]!).toBeLessThanOrEqual(0.3);
    expect(PAMM_CANOPY_BOTTOM - PAMM_PLINTH).toBeGreaterThan(12);
    for (const g of pammGardens()) {
      const floor = g.u > PAMM_BAY_STAIR.u0 ? 1.2 : PAMM_PLINTH;
      expect(PAMM_CANOPY_BOTTOM - g.length - floor).toBeGreaterThanOrEqual(2.5);
      expect(g.length).toBeGreaterThanOrEqual(8.5);
    }
    expect(pammGardens().length).toBe(67);
    expect(pammColumns().length).toBeGreaterThan(20);
  });
});
