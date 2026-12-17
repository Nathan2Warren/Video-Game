import { resolve } from 'node:path';
import { Vector2 } from 'three/webgpu';
import { expect, it } from 'vitest';
import { miamiGroundY, miamiToWorld, STANDING_HEIGHT, viaductDepth, ViaductIndex, WATER_LEVEL } from '@game/shared';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { decodeBlockout } from '@game/shared/miami-blockout-code';
import { shippedGround } from '../../../shared/src/world/miami/shipped-ground.fixture';
import { coastCrossings } from './coast';
import { curvedRows } from './smooth-outline';

const field = shippedGround(resolve(import.meta.dirname, '../../../../assets/miami/ground'));
const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
const fork = miamiToWorld(-7085.1, 2954.1);
const bank = miamiToWorld(-7113, 2772);

it.each([
  { way: 'Commodore w135234445', end: miamiToWorld(-7154.3, 2718.2), length: 430, spans: 2 },
  { way: 'Rickenbacker w135234458', end: miamiToWorld(-7041.3, 2995.3), length: 60, spans: 0 },
])('keeps $way level across the mainland fill and clear of the fixed decks (#2063)', ({ end, length, spans }) => {
  // Identify both ribbons by the same fork and their far ends. Street indices change with each rebuild.
  const at = (i: number, pt: typeof fork) => Math.hypot(d.streetXz[2 * i]! - pt.x, d.streetXz[2 * i + 1]! - pt.z) < 0.01;
  const s = d.streetWidth.findIndex((w, i) => w === 2.5 && at(d.streetStart[i]!, fork) && at(d.streetStart[i + 1]! - 1, end));
  expect(s).toBeGreaterThanOrEqual(0);
  const first = d.streetStart[s]!, last = d.streetStart[s + 1]! - 1;
  const decks = new ViaductIndex(coastCrossings().filter(m => m.data.id.startsWith('rickenbacker-')).map(m => m.viaduct));
  const under = new Set<number>();
  let run = 0, along = 0, across = 0, tilt = 0, approach = 0, clearance = Infinity, lowest = Infinity;
  for (let p = first; p < last; p++) {
    const rows = curvedRows(d.streetXz, p, first, last, d.streetWidth[s]! / 2);
    for (let j = 1; j < rows.length; j++) {
      const [l0, r0] = rows[j - 1]!, [l1, r1] = rows[j]!;
      const a = new Vector2(...l0), b = new Vector2(...r0);
      const c = new Vector2(...l1), e = new Vector2(...r1);
      const count = Math.ceil(Math.max(a.distanceTo(c), b.distanceTo(e)) * 5);
      run += a.clone().lerp(b, 0.5).distanceTo(c.clone().lerp(e, 0.5));
      let previous: { point: Vector2; y: number }[] = [];
      for (let k = 0; k <= count; k++) {
        const l = a.clone().lerp(c, k / count), r = b.clone().lerp(e, k / count);
        const row = [0, 0.25, 0.5, 0.75, 1].map((t, i) => {
          const point = l.clone().lerp(r, t);
          const y = miamiGroundY(point.x, point.y, field);
          lowest = Math.min(lowest, y);
          const before = previous[i];
          if (before) along = Math.max(along, Math.abs(before.y - y) / point.distanceTo(before.point));
          const road = decks.surfaceAt(point.x, point.y);
          if (road) {
            under.add(road.viaduct);
            clearance = Math.min(clearance, road.h - viaductDepth(decks.viaducts[road.viaduct]!, road.along) - y);
          }
          return { point, y };
        });
        const width = l.distanceTo(r);
        for (let i = 1; i < row.length; i++) across = Math.max(across, Math.abs(row[i]!.y - row[i - 1]!.y) * 4 / width);
        const span = Math.abs(row[0]!.y - row[4]!.y) / width;
        tilt = Math.max(tilt, span);
        if ([fork, bank].some(site => Math.hypot(l.x - site.x, l.y - site.z) < 14)) approach = Math.max(approach, span);
        previous = row;
      }
    }
  }
  expect(run).toBeGreaterThan(length - 1);
  expect(approach).toBeLessThan(0.025); // Previously 59% across the bank and 39% at the fork.
  expect(tilt).toBeLessThan(0.08);
  expect(across).toBeLessThan(0.14);
  expect(along).toBeLessThan(0.13);
  expect(under.size).toBe(spans);
  expect(clearance).toBeGreaterThan(STANDING_HEIGHT + 0.20);
  expect(lowest).toBeGreaterThan(WATER_LEVEL + 0.30);
});

it('drains the low walk toward the shore beneath each carriageway', () => {
  const height = (x: number, z: number) => {
    const p = miamiToWorld(x, z);
    return miamiGroundY(p.x, p.z, field);
  };
  for (const [x, z] of [[-7028, 2988], [-6996, 2964]] as const) {
    const drop = height(x, z) - height(x + 2, z + 2);
    expect(drop).toBeGreaterThan(0.01);
    expect(drop).toBeLessThan(0.08);
  }
});
