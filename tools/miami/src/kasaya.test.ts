import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { KASAYA_BOWL, KASAYA_CANOPY, kasayaPrisms } from '../../../packages/shared/src/world/miami/kasaya';
import { MIAMI_BLOCKOUT_DATA } from '../../../packages/shared/src/world/miami/blockout-data';
import { decodeBlockout, prismRings } from '../../../packages/shared/src/world/miami/blockout';
import { miamiToWorld } from '../../../packages/shared/src/world/miami/frame';
import { MIAMI_DATA_DIR, readLocal, type Pt } from './data';
import { kasayaJson } from './kasaya';

it('builds every Kasaya solid from the current shared plan, quantised to decimetres (#1474)', () => {
  expect(readFileSync(join(MIAMI_DATA_DIR, 'kasaya.json'), 'utf8')).toBe(kasayaJson());
  const data = decodeBlockout(MIAMI_BLOCKOUT_DATA);
  const source = readLocal<{ items: { id: string; outline: Pt[] }[] }>('buildings.json');
  for (const id of [KASAYA_BOWL, KASAYA_CANOPY]) {
    const b = data.ids.indexOf(id);
    const first = data.buildingPrism[b]!;
    const design = kasayaPrisms(id, source.items.find((q) => q.id === id)!.outline)!;
    expect(data.prismBottom[first]).toBeCloseTo(design.soffit, 4);
    expect(data.buildingPrism[b + 1]! - first).toBe(1 + design.prisms.length);
    for (const [i, { top, bottom, ring }] of design.prisms.entries()) {
      const p = first + i + 1;
      expect(Math.abs(data.prismTop[p]! - top)).toBeLessThan(0.051);
      expect(Math.abs(data.prismBottom[p]! - bottom)).toBeLessThan(0.051);
      const points = prismRings(data, p)[0]!;
      expect(points).toHaveLength(ring.length);
      points.forEach(([x, z], j) => {
        const a = miamiToWorld(...ring[j]!);
        expect(Math.hypot(x - a.x, z - a.z)).toBeLessThan(0.072);
      });
    }
  }
});
