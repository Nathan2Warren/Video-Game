import { expect, it } from 'vitest';
import { miamiToLocal, miamiToWorld, tileAt, tileKey } from '@game/shared';
import { BayfrontBuilder } from '@game/shared/miami-bayfront';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { decodeBlockout } from '@game/shared/miami-blockout-code';
import { theatreScreen } from './lincoln-theatre';
import { bayfrontGeometry } from './site-geometry';

it('batches the pierced returns and backlight on the cinema tile, below the parapet', () => {
  const data = decodeBlockout(MIAMI_BLOCKOUT_DATA);
  const b = new BayfrontBuilder(data, null, true);
  const { base } = b.building('sb-w120105957');
  theatreScreen(b);
  expect(b.batches.size).toBe(1);
  const batch = [...b.batches.values()][0]!;
  expect(batch.tile).toBe(data.buildingTile[data.ids.indexOf('sb-w120105957')]);
  const g = bayfrontGeometry(batch);
  expect(Object.keys(g.attributes).length).toBeLessThanOrEqual(8);
  expect(g.index!.count / 3).toBeLessThan(5000);
  expect(batch.glow.filter(x => x > 0)).toHaveLength(4);
  expect(new Set(batch.colors)).toContain(0xeee8d9);
  expect(new Set(batch.colors)).toContain(0x8b9b9c);
  const pos = g.getAttribute('position');
  // The entrance projects across a tile edge. Keep it in the cinema's owner
  // batch while every physical vertex stays in the front bay to the south.
  const entrance = miamiToWorld(-235.45, -1777.72);
  const frontTile = tileAt(entrance.x, entrance.z);
  const frontKey = tileKey(frontTile.tx, frontTile.tz);
  expect(frontKey).not.toBe(batch.tile);
  const depths = new Set<number>();
  for (let i = 0; i < pos.count; ++i) {
    const x = pos.getX(i), z = pos.getZ(i);
    const p = miamiToLocal(x, z), tile = tileAt(x, z);
    if (tileKey(tile.tx, tile.tz) !== frontKey || p.x < -240 || p.x > -231 || p.z < -1778 || p.z > -1776 || pos.getY(i) - base > 24.46)
      throw new Error('Screen escaped the entrance bay at vertex ' + i);
    depths.add(Math.round((p.z + (p.x + 235.44) * 0.032) * 100));
  }
  expect(depths.size).toBeGreaterThan(3);
  g.dispose();
});
