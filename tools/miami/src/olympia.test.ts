import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { OLYMPIA_MARQUEE, OLYMPIA_OFFICE, OLYMPIA_SOFFIT, OLYMPIA_SOLIDS } from '../../../packages/shared/src/world/miami/olympia';
import { MIAMI_BLOCKOUT_DATA } from '../../../packages/shared/src/world/miami/blockout-data';
import { decodeBlockout, prismRings } from '../../../packages/shared/src/world/miami/blockout';
import { miamiToWorld } from '../../../packages/shared/src/world/miami/frame';
import { MIAMI_DATA_DIR } from './data';
import { olympiaJson } from './olympia';

it('bakes the Olympia booth, readerboard and blade in design order on the same footprint as the drawing', () => {
  expect(readFileSync(join(MIAMI_DATA_DIR, 'olympia.json'), 'utf8')).toBe(olympiaJson());
  const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
  const b = d.ids.indexOf(OLYMPIA_OFFICE);
  const first = d.buildingPrism[b]!;
  expect(d.buildingPrism[b + 1]! - first).toBe(2);
  const canopy = d.buildingPrism[d.ids.indexOf(OLYMPIA_MARQUEE)]!;
  expect(d.prismBottom[canopy]).toBeCloseTo(OLYMPIA_SOFFIT, 4);
  expect(d.prismTop[canopy]).toBeCloseTo(5.5, 4);
  expect(d.buildingPrism[d.ids.indexOf(OLYMPIA_MARQUEE) + 1]! - canopy).toBe(3);
  const cursor = { [OLYMPIA_OFFICE]: first, [OLYMPIA_MARQUEE]: canopy };
  OLYMPIA_SOLIDS.forEach(s => {
    const p = ++cursor[s.owner];
    expect(d.prismBottom[p]).toBeCloseTo(s.bottom, 4);
    expect(d.prismTop[p]).toBeCloseTo(s.top, 4);
    const ring = prismRings(d, p)[0]!;
    expect(ring).toHaveLength(s.ring.length);
    ring.forEach(([x, z], k) => {
      const at = miamiToWorld(...s.ring[k]!);
      expect(Math.hypot(x - at.x, z - at.z)).toBeLessThan(0.071);
    });
  });
});
