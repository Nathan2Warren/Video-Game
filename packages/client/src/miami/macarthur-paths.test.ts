import { resolve } from 'node:path';
import { Vector2 } from 'three/webgpu';
import { expect, it } from 'vitest';
import { miamiGroundY, miamiToWorld } from '@game/shared';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { decodeBlockout } from '@game/shared/miami-blockout-code';
import { shippedGround } from '../../../shared/src/world/miami/shipped-ground.fixture';
import { coastCrossings } from './coast';
import { curvedRows } from './smooth-outline';

const field = shippedGround(resolve(import.meta.dirname, '../../../../assets/miami/ground'));
const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);

it.each([
  { way: 'w230521237', road: 'macarthur-wb', landing: miamiToWorld(-5397.1, -1366.9), north: true },
  { way: 'w230521236', road: 'macarthur-eb', landing: miamiToWorld(-5393.8, -1319), north: false },
])('keeps $way on the raised side of the mainland bank up to the bridge cut (#2062)', ({ road, landing, north }) => {
  // The two ribbons run in opposite directions. Street indices move with unrelated map edits.
  const street = d.streetWidth.findIndex((width, i) => {
    const p = north ? d.streetStart[i]! : d.streetStart[i + 1]! - 1;
    return width === 2 && Math.hypot(d.streetXz[2 * p]! - landing.x, d.streetXz[2 * p + 1]! - landing.z) < 0.01;
  });
  expect(street).toBeGreaterThanOrEqual(0);
  const first = d.streetStart[street]!, last = d.streetStart[street + 1]! - 1;
  const deck = coastCrossings().find((m) => m.data.id === road)!.viaduct;
  const distance = (p: { x: number; z: number }) => Math.hypot(p.x - landing.x, p.z - landing.z);
  const adjacent = deck.points.reduce((a, b) => distance(a) < distance(b) ? a : b);
  expect((landing.z - adjacent.z) * (north ? -1 : 1)).toBeGreaterThan(deck.width / 2 + 1);
  expect(Math.abs(miamiGroundY(landing.x, landing.z, field) - adjacent.h)).toBeLessThan(0.12);

  // Follow both edges and the centre of the rendered ribbon, including the tile boundaries.
  let length = 0, grade = 0, span = 0, approach = 0;
  for (let p = first; p < last; p++) {
    const rows = curvedRows(d.streetXz, p, first, last, 1);
    for (let i = 1; i < rows.length; i++) {
      const [l0, r0] = rows[i - 1]!, [l1, r1] = rows[i]!;
      const a = new Vector2(...l0), b = new Vector2(...r0);
      const c = new Vector2(...l1), e = new Vector2(...r1);
      const count = Math.ceil(Math.max(a.distanceTo(c), b.distanceTo(e)) * 4);
      length += a.distanceTo(c);
      let prev: { point: Vector2; y: number }[] = [];
      for (let j = 0; j <= count; j++) {
        const left = a.clone().lerp(c, j / count), right = b.clone().lerp(e, j / count);
        const samples = [left, left.clone().lerp(right, 0.5), right].map((point, k) => {
          const y = miamiGroundY(point.x, point.y, field);
          const prior = prev[k];
          if (prior) grade = Math.max(grade, Math.abs(prior.y - y) / point.distanceTo(prior.point));
          return { point, y };
        });
        const tilt = Math.abs(samples[0]!.y - samples[2]!.y);
        span = Math.max(span, tilt);
        if (landing.x - left.x < 25) approach = Math.max(approach, tilt);
        prev = samples;
      }
    }
  }
  expect(length).toBeGreaterThan(north ? 210 : 350);
  expect(grade).toBeLessThan(0.105);
  expect(span).toBeLessThan(0.105);
  // The last 25 m used to tip by 1.015 m north and 0.575 m south across just 2 m.
  expect(approach).toBeLessThan(0.015);
});
