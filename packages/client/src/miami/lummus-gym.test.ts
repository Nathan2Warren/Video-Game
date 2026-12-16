import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { miamiGroundY } from '@game/shared';
import { gymPoint, LUMMUS_GYM as gym } from '@game/shared/miami-lummus-gym';
import { shippedGround } from '../../../shared/src/world/miami/shipped-ground.fixture';
import { lummusGym } from './lummus-gym';

const field = shippedGround(resolve(import.meta.dirname, '../../../../assets/miami/ground'));

describe('Muscle Beach mesh (#1533)', () => {
  it.each(['low', 'medium'] as const)('keeps all eight fixtures grounded on the sloped rubber pad (%s)', tier => {
    const geom = lummusGym(field, tier === 'low');
    try {
      const p = geom.getAttribute('position'), c = geom.getAttribute('color'), n = geom.getAttribute('normal');
      expect(gym.surface).toBeGreaterThan(0.025); // SAND_Y in miami-blockout-view
      expect(gym.surface + 0.012).toBeLessThan(0.05);
      expect(geom.groups).toHaveLength(0);
      expect(geom.index).toBeNull();
      expect(p.count / 3).toBeLessThan(tier === 'low' ? 5500 : 14000);
      expect(n.count).toBe(p.count);
      expect(c.count).toBe(p.count);
      let lowest = Infinity, highest = -Infinity, minNormal = Infinity;
      const points: [number, number, number][] = [];
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
        const h = y - miamiGroundY(x, z, field);
        lowest = Math.min(lowest, h);
        highest = Math.max(highest, h);
        minNormal = Math.min(minNormal, Math.hypot(n.getX(i), n.getY(i), n.getZ(i)));
        if (h > 0.06) points.push([x, y, z]);
      }
      expect(lowest).toBeGreaterThan(-0.05);
      expect(highest).toBeGreaterThan(4);
      expect(minNormal).toBeGreaterThan(0.99);
      const topAt = (u: number, v: number, radius: number) => {
        const q = gymPoint(u, v);
        let top = -Infinity;
        for (const [x, y, z] of points) if (Math.hypot(x - q.x, z - q.z) < radius) top = Math.max(y, top);
        return top - miamiGroundY(q.x, q.z, field) - gym.surface;
      };
      for (const { u, v, part } of gym.equipment) {
        if (part === 'bench') expect(topAt(u, v, 0.95)).toBeCloseTo(gym.benchTop, 1);
        if (part === 'dip') expect(topAt(u, v, 1)).toBeCloseTo(gym.dipHeight + 0.031, 1);
        if (part === 'arch') expect(topAt(u, v, 1.5)).toBeCloseTo(gym.archHeight + 0.15, 1);
        if (part === 'tree') expect(topAt(u, v, 2.5)).toBeGreaterThan(4);
        if (part === 'bars') {
          // Mid-grip points are measured at the wrist, clear of the taller posts.
          gym.barHeights.forEach((h, i) => expect(topAt(u, v + (i - 0.5) * gym.barSpan, 0.5)).toBeCloseTo(h + 0.024, 1));
        }
      }
    } finally {
      geom.dispose();
    }
  });
});
