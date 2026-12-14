import { describe, expect, it } from 'vitest';
import { inflateRawSync } from 'node:zlib';
import { resolve } from 'node:path';
import { miamiToWorld } from '@game/shared';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { decodeBlockout } from '@game/shared/miami-blockout-code';
import { MIAMI_MAP_USES, readMiamiMap, readMiamiTable } from '@game/shared/miami-tables';
import { BayfrontBuilder, buildPark } from '@game/shared/miami-bayfront';
import { MIAMI_TABLES } from '../../../../tools/assets/src/miami/registry';
import { writeMiamiTable } from '../../../../tools/assets/src/miami/container';
import { bayfrontGeometry, parkPaving } from './bayfront-park-view';

describe('Bayfront drawing', () => {
  it('draws the three mapped plazas and leaves all lawn islands open', async () => {
    const map = MIAMI_TABLES.find((s) => s.id === 'miami/brickell-downtown-map')!;
    const file = readMiamiTable(writeMiamiTable(map.build(resolve(import.meta.dirname, '../../../..'))));
    const { landuse } = await readMiamiMap(file, async (bytes) => inflateRawSync(bytes));
    expect([...landuse.kind].filter((i) => MIAMI_MAP_USES[i] === 'pedestrian')).toHaveLength(3);
    const g = parkPaving(landuse, null);
    const p = g.getAttribute('position'),
      index = g.index!;
    let area = 0;
    const west = miamiToWorld(-5680, -547),
      east = miamiToWorld(-5190, 258);
    for (let i = 0; i < index.count; i += 3) {
      const a = index.getX(i),
        b = index.getX(i + 1),
        c = index.getX(i + 2);
      const x = p.getX(a),
        z = p.getZ(a);
      expect(x >= west.x && x <= east.x && z >= west.z && z <= east.z).toBe(true);
      const twice = (p.getZ(b) - z) * (p.getX(c) - x) - (p.getX(b) - x) * (p.getZ(c) - z);
      expect(twice).toBeGreaterThanOrEqual(0);
      area += twice / 2;
    }
    // r10091151 exterior less 18 holes, plus w730272244 and w730272243.
    expect(Math.abs(area - (67662.885 - 41473.044 + 141.518 + 60.214))).toBeLessThan(1);
    g.dispose();
  });

  it('keeps the tile batches within WebGPU and phone geometry limits', () => {
    const builder = new BayfrontBuilder(decodeBlockout(MIAMI_BLOCKOUT_DATA), null, true);
    buildPark(builder);
    let total = 0;
    for (const batch of builder.batches.values()) {
      const g = bayfrontGeometry(batch);
      expect(Object.keys(g.attributes).length).toBeLessThanOrEqual(8);
      total += g.index!.count / 3;
      g.dispose();
    }
    expect(total).toBeLessThan(60000);
  });
});
