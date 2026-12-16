import { expect, it } from 'vitest';
import { miamiToLocal } from '@game/shared';
import { BayfrontBuilder } from '@game/shared/miami-bayfront';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { decodeBlockout } from '@game/shared/miami-blockout-code';
import { LINCOLN_SIGNALS } from '@game/shared/miami-lincoln';
import { approachSignals } from './lincoln-signals';

it('merges the two Lincoln approaches into one mesh and keeps all three lens channels', () => {
  const b = new BayfrontBuilder(decodeBlockout(MIAMI_BLOCKOUT_DATA), null, true);
  const part = {
    position: Float32Array.of(0, 0, 0, 1, 0, 0, 1, 1, 0),
    normal: Float32Array.of(0, 0, 1, 0, 0, 1, 0, 0, 1),
    uv: Float32Array.of(0, 0, 1, 0, 1, 1),
    index: Uint16Array.of(0, 1, 2),
  };
  const channels = ['metal', 'signal-red', 'signal-amber', 'signal-green', 'signal-border'];
  const mesh = approachSignals(b, new Map([['traffic-signal', new Map(channels.map(ch => [ch, part]))]]));
  const { index, attributes } = mesh.geometry;
  expect(Object.keys(attributes).length).toBeLessThanOrEqual(8);
  expect(index!.count).toBe(3 * channels.length * LINCOLN_SIGNALS.length);
  const xyz = mesh.geometry.getAttribute('position');
  const lamp = mesh.geometry.getAttribute('lamp');
  for (const [i, pole] of LINCOLN_SIGNALS.entries()) {
    const p = miamiToLocal(xyz.getX(i * 3), xyz.getZ(i * 3));
    expect(p.x).toBeCloseTo(pole.x, 2);
    expect(p.z).toBeCloseTo(pole.z, 2);
    for (let k = 0; k < channels.length; k++) {
      const j = 6 * k + 3 * i;
      expect([lamp.getX(j), lamp.getY(j), lamp.getZ(j)]).toEqual([1, 2, 3].map(n => +(k === n)));
    }
  }
  mesh.geometry.dispose();
  if (!Array.isArray(mesh.material)) mesh.material.dispose();
});
