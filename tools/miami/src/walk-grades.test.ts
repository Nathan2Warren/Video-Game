import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { miamiToWorld } from '../../../packages/shared/src/world/miami/frame';
import { shippedGround } from '../../../packages/shared/src/world/miami/shipped-ground.fixture';
import { MIAMI_DATA_DIR } from './data';
import { screenWalks } from './walk-grades';

it('keeps both axes of the plaza and the full width of the repaired walks traversable (#2021)', () => {
  // Packet coordinates stay valid when the frame moves or the street indices change.
  const region = (name: string, x: number, z: number, dx: number, dz: number,
    maxAlong: number, maxAcross: number, maxSpan: number) => ({
    name, ...miamiToWorld(x, z), dx, dz, maxAlong, maxAcross, maxSpan, along: 0, across: 0, span: 0,
  });
  const dune = region('#2025', 292, -942, 5, 5, 0.15, 0.12, 0.03);
  const beach = [
    dune,
    // Canopy Park (#2059). Include the loop, the cross paths at the bend
    // and the north exit, where the two paths meet again.
    region('Canopy Park junction', -931, -145, 18, 23, 0.12, 0.105, 0.06),
    region('Canopy Park north', -945, -170, 7, 12, 0.11, 0.09, 0.05),
    region('w313194234', 165, -276, 9, 9, 0.15, 0.11, 0.05),
    region('w313194235', 167, -289, 7, 3, 0.18, 0.08, 0.04),
    region('w313194269', 212, -495, 7, 6, 0.13, 0.09, 0.04),
    region('w313194270', 199, -399, 7, 7, 0.13, 0.06, 0.05),
    region('w313194255', 291, -956, 6, 4, 0.16, 0.07, 0.05),
    region('w313194246', 318, -1206, 6, 5, 0.11, 0.06, 0.02),
  ];
  const upper = region('museum', -5544, -1100, 10, 6, 0.10, 0.18, 0.06);
  const lower = region('lawn', -5544, -1094, 10, 5, 0.10, 0.18, 0.12);
  const mainland = [
    upper, lower,
    region('South River Drive under SW 1st (#2064)', -6949, 232, 11, 13, 0.10, 0.10, 0.06),
    region('lower sidewalk', -5367.5, -210.2, 3, 1.8, 0.12, 0.30, 0.19),
    region('amphitheatre', -5341, -171, 19, 9, 0.12, 0.11, 0.06),
    region('w618950092', -5636, 800, 1.7, 4, 0.10, 0.15, 0.07),
  ];
  const plaza = miamiToWorld(-5505, -80);
  const divide = miamiToWorld(-2000, 0).x; // In the bay, west of Canopy Park.
  let east = 0, south = 0;
  const field = shippedGround(resolve(MIAMI_DATA_DIR, 'ground'));
  screenWalks(field, (id, axis, x, z, grade) => {
    if (axis === 'east' || axis === 'south') {
      if (id === 'r10091151' && Math.abs(x - plaza.x) < 8 && Math.abs(z - plaza.z) < 8) {
        if (axis === 'east') east = Math.max(east, grade);
        else south = Math.max(south, grade);
      }
      return;
    }
    for (const r of x > divide ? beach : mainland) {
      if (Math.abs(x - r.x) >= r.dx || Math.abs(z - r.z) >= r.dz) continue;
      if (r === upper && id !== 'ferre-2' || r === lower && id.startsWith('ferre')) continue;
      r[axis] = Math.max(r[axis], grade);
    }
  });
  // Before #2020 this paving folded by >40%. Before #2025 the full-width tilt was 29%.
  expect(east).toBeGreaterThan(0);
  expect(east).toBeLessThan(0.12);
  expect(south).toBeGreaterThan(0.05);
  expect(south).toBeLessThan(0.12);
  expect(dune.along).toBeGreaterThan(0.08);
  for (const r of [...beach, ...mainland]) {
    expect(Math.min(r.along, r.across, r.span), r.name).toBeGreaterThan(0);
    expect(r.along, r.name).toBeLessThan(r.maxAlong);
    expect(r.across, r.name).toBeLessThan(r.maxAcross);
    expect(r.span, r.name).toBeLessThan(r.maxSpan);
  }
});
