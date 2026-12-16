import { readFileSync } from 'node:fs';
import { it, expect } from 'vitest';
import { COURTHOUSE_PATH, courthouseData } from './courthouse';
import { MIAMI_BLOCKOUT_DATA } from '../../../packages/shared/src/world/miami/blockout-data';
import { decodeBlockout, prismRings } from '../../../packages/shared/src/world/miami/blockout';
import { miamiToWorld } from '../../../packages/shared/src/world/miami/frame';

it('bakes every OSM tier, pyramid course and entrance step of the Courthouse in order', () => {
  const plan = courthouseData();
  expect(readFileSync(COURTHOUSE_PATH, 'utf8')).toBe(JSON.stringify(plan) + '\n');
  const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
  const b = d.ids.indexOf(plan.id);
  const start = d.buildingPrism[b]!;
  expect(d.buildingPrism[b + 1]! - start).toBe(plan.prisms.length);
  for (const [i, prism] of plan.prisms.entries()) {
    const p = start + i;
    expect(Math.abs(d.prismBottom[p]! - prism.bottom)).toBeLessThanOrEqual(0.051);
    expect(Math.abs(d.prismTop[p]! - prism.top)).toBeLessThanOrEqual(0.051);
    const ring = prismRings(d, p)[0]!;
    expect(ring).toHaveLength(prism.ring.length);
    for (const [k, [x, z]] of ring.entries()) {
      const q = miamiToWorld(...prism.ring[k]!);
      expect(Math.hypot(x - q.x, z - q.z)).toBeLessThan(0.072);
    }
  }
});
