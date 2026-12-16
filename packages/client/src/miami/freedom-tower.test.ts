import { describe, expect, it } from 'vitest';
import { decodeBlockout, prismRings } from '@game/shared/miami-blockout-code';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { blockoutColliderParts } from '@game/shared/miami-blockout-physics';
import { miamiToWorld } from '@game/shared';
import { freedomTower, FREEDOM_TOWER_GLASS, FREEDOM_TOWER_ID, FREEDOM_TOWER_OPENING, type MassingSink } from './freedom-tower';
import { FreedomTowerLight } from './freedom-tower-light';

const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
const b = d.ids.indexOf(FREEDOM_TOWER_ID);
const BASE = 3;

function build(): MassingSink {
  const out: MassingSink = { pos: [], nrm: [], col: [], idx: [] };
  freedomTower(out, d, b, BASE);
  return out;
}

describe('Freedom Tower (#1469)', () => {
  it('is in the blockout and keeps its prisms as its collider', () => {
    expect(b).toBeGreaterThanOrEqual(0);
    const parts = blockoutColliderParts(d);
    expect(parts.some((p) => p.buildings.includes(b))).toBe(true);
  });

  it('stands on its footprint from its base to the published 86.3 m, its vane over the OSM spire', () => {
    const { pos } = build();
    let [west, east, north, south] = [Infinity, -Infinity, Infinity, -Infinity];
    for (let p = d.buildingPrism[b]!; p < d.buildingPrism[b + 1]!; p++) {
      for (const [x, z] of prismRings(d, p)[0]!) [west, east, north, south] = [Math.min(west, x), Math.max(east, x), Math.min(north, z), Math.max(south, z)];
    }
    let top = -Infinity, topAt = [0, 0], low = Infinity;
    for (let i = 0; i < pos.length; i += 3) {
      const [x, y, z] = [pos[i]!, pos[i + 1]!, pos[i + 2]!];
      // Cornices, sills and the entrance bay stand proud of the walls by at most about 1.5 m.
      expect(x).toBeGreaterThan(west - 1.6);
      expect(x).toBeLessThan(east + 1.6);
      expect(z).toBeGreaterThan(north - 1.6);
      expect(z).toBeLessThan(south + 1.6);
      low = Math.min(low, y);
      if (y > top) [top, topAt] = [y, [x, z]];
    }
    expect(low).toBeCloseTo(BASE, 3);
    expect(top - BASE).toBeCloseTo(86.3, 2);
    const spire = miamiToWorld(-5778.5, -587.94);
    expect(Math.hypot(topAt[0]! - spire.x, topAt[1]! - spire.z)).toBeLessThan(0.8);
  });

  it('turns every face the way its normal says (a consistent winding) and stays inside its triangle budget', () => {
    const { pos, nrm, idx } = build();
    expect(idx.length / 3).toBeLessThan(22500);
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

  it('tells its night light where it stands: the shaft under the spire, its boulevard face looking east', () => {
    const out: MassingSink = { pos: [], nrm: [], col: [], idx: [] };
    const frame = freedomTower(out, d, b, BASE);
    const spire = miamiToWorld(-5778.5, -587.94);
    expect(Math.hypot(frame.centre[0] - spire.x, frame.centre[1] - spire.z)).toBeLessThan(0.8);
    expect(frame.base).toBe(BASE);
    expect(frame.out[0]).toBeGreaterThan(0.95);
    expect(Math.hypot(...frame.out)).toBeCloseTo(1, 6);
    for (const half of frame.half) {
      expect(half).toBeGreaterThan(4);
      expect(half).toBeLessThan(10);
    }
    const light = new FreedomTowerLight();
    expect(light.night.value).toBe(0);
    expect(() => light.place(frame)).not.toThrow();
    expect(light.emissive).toBeDefined();
  });

  it('keeps the colours the night light finds lit rooms by: glass on the shaft, dark openings in the belfry only', () => {
    const { pos, col } = build();
    const is = (i: number, c: readonly [number, number, number]) => col[i] === c[0] && col[i + 1] === c[1] && col[i + 2] === c[2];
    let [glass, openings] = [0, 0];
    for (let i = 0; i < col.length; i += 3) {
      const y = pos[i + 1]! - BASE;
      if (is(i, FREEDOM_TOWER_GLASS) && y > 17 && y < 56) glass++;
      if (is(i, FREEDOM_TOWER_OPENING)) {
        openings++;
        // Below the belfry an opening would glow like one (freedom-tower-light.ts lights them from 56.3 m up).
        expect(y).toBeGreaterThanOrEqual(56);
      }
    }
    // Twelve floors of three windows on four faces, four vertices a pane.
    expect(glass).toBeGreaterThanOrEqual(12 * 3 * 4 * 4);
    expect(openings).toBeGreaterThan(0);
    expect(FREEDOM_TOWER_GLASS).not.toEqual(FREEDOM_TOWER_OPENING);
  });
});
