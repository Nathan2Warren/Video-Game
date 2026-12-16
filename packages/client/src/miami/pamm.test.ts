import { describe, expect, it } from 'vitest';
import { miamiToWorld } from '@game/shared';
import { PAMM_CANOPY_TOP, PAMM_LENGTH, PAMM_ORIGIN, PAMM_PARK_STAIR, PAMM_U, PAMM_V, PAMM_WIDTH } from '@game/shared/miami-museum-park';
import type { MassingSink } from './massing-builder';
import { pamm, PAMM_PRISM_COUNT } from './pamm';

const BASE = 1.4;

function build(): MassingSink {
  const out: MassingSink = { pos: [], nrm: [], col: [], idx: [] };
  pamm(out, BASE);
  return out;
}

describe('Pérez Art Museum drawing (#1475)', () => {
  it('stays on its canopy and stairs, from under its plinth to the canopy top', () => {
    const { pos } = build();
    const o = miamiToWorld(PAMM_ORIGIN[0], PAMM_ORIGIN[1]);
    let top = -Infinity;
    for (let i = 0; i < pos.length; i += 3) {
      const [dx, y, dz] = [pos[i]! - o.x, pos[i + 1]!, pos[i + 2]! - o.z];
      const [u, v] = [dx * PAMM_U[0] + dz * PAMM_U[1], dx * PAMM_V[0] + dz * PAMM_V[1]];
      expect(u).toBeGreaterThan(-0.1);
      expect(u).toBeLessThan(PAMM_LENGTH + 0.1);
      expect(v).toBeGreaterThan(-0.1);
      expect(v).toBeLessThan(PAMM_WIDTH + PAMM_PARK_STAIR.depth * PAMM_PARK_STAIR.steps + 0.1);
      expect(y).toBeGreaterThanOrEqual(BASE - 0.61);
      top = Math.max(top, y);
    }
    expect(top - BASE).toBeCloseTo(PAMM_CANOPY_TOP, 3);
    expect(PAMM_PRISM_COUNT).toBeGreaterThan(50);
  });

  it('turns every face the way its normal says and stays inside its triangle budget', () => {
    const { pos, nrm, idx } = build();
    expect(idx.length / 3).toBeLessThan(26000);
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
