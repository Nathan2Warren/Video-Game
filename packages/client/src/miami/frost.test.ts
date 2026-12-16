import { describe, expect, it } from 'vitest';
import { miamiToWorld } from '@game/shared';
import { FROST_CORE, FROST_DECK, FROST_PLANT, FROST_SITE, FROST_STAIR, frostPrisms, pammPrisms } from '@game/shared/miami-museum-park';
import type { MassingSink } from './massing-builder';
import { frost, FROST_PRISM_COUNT } from './frost';
import { MUSEUM_PARK_PRISM_COUNT } from './museum-park';
import { PAMM_PRISM_COUNT } from './pamm';

const BASE = 1.4;

function build(): MassingSink {
  const out: MassingSink = { pos: [], nrm: [], col: [], idx: [] };
  frost(out, BASE);
  return out;
}

describe('Frost Museum of Science drawing (#1475)', () => {
  it('stays on its site and stair, from under its deck to its tallest core', () => {
    const { pos } = build();
    const xs = FROST_SITE.map((p) => miamiToWorld(p[0], p[1]));
    const [x0, x1] = [Math.min(...xs.map((p) => p.x)), Math.max(...xs.map((p) => p.x))];
    const [z0, z1] = [Math.min(...xs.map((p) => p.z)), Math.max(...xs.map((p) => p.z))];
    const out = FROST_STAIR.tread * FROST_STAIR.steps + 0.5;
    let top = -Infinity;
    for (let i = 0; i < pos.length; i += 3) {
      expect(pos[i]!).toBeGreaterThan(x0 - 2);
      expect(pos[i]!).toBeLessThan(x1 + 2);
      expect(pos[i + 2]!).toBeGreaterThan(z0 - 2);
      expect(pos[i + 2]!).toBeLessThan(z1 + out);
      expect(pos[i + 1]!).toBeGreaterThanOrEqual(BASE - 0.61);
      top = Math.max(top, pos[i + 1]!);
    }
    expect(top - BASE).toBeCloseTo(Math.max(FROST_CORE.top, ...FROST_PLANT.map((p) => p.top)), 3);
    expect(FROST_DECK).toBeGreaterThan(4);
  });

  it('skips exactly its and PAMM\'s prisms at the end of the building', () => {
    expect(FROST_PRISM_COUNT).toBe(frostPrisms().length);
    expect(MUSEUM_PARK_PRISM_COUNT).toBe(frostPrisms().length + pammPrisms().length);
    expect(PAMM_PRISM_COUNT).toBe(pammPrisms().length);
  });

  it('turns every face the way its normal says and stays inside its triangle budget', () => {
    const { pos, nrm, idx } = build();
    expect(idx.length / 3).toBeLessThan(20000);
    expect(nrm.length).toBe(pos.length);
    let bad = 0;
    for (let t = 0; t < idx.length; t += 3) {
      const [a, c, e] = [idx[t]! * 3, idx[t + 1]! * 3, idx[t + 2]! * 3];
      const u = [pos[c]! - pos[a]!, pos[c + 1]! - pos[a + 1]!, pos[c + 2]! - pos[a + 2]!];
      const v = [pos[e]! - pos[a]!, pos[e + 1]! - pos[a + 1]!, pos[e + 2]! - pos[a + 2]!];
      const n = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
      if (Math.hypot(n[0]!, n[1]!, n[2]!) < 1e-9) continue;
      if (n[0]! * nrm[a]! + n[1]! * nrm[a + 1]! + n[2]! * nrm[a + 2]! <= 0) bad++;
    }
    expect(bad).toBe(0);
  });
});
