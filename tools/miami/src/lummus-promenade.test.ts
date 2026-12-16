import { describe, expect, it } from 'vitest';
import { LUMMUS_BENCHES, LUMMUS_ENTRIES, NINTH_SHADE as shade, shadeLocal } from '../../../packages/shared/src/world/miami/lummus-promenade-data';
import { LUMMUS_COURT_POSTS } from '../../../packages/shared/src/world/miami/lummus-courts';
import { promenadePieces } from '../../../packages/shared/src/world/miami/lummus-promenade-physics';
import { miamiToWorld } from '../../../packages/shared/src/world/miami/frame';
import { insideRing } from '../../../packages/shared/src/world/miami/deco-facade';
import { segDistance } from '../../../packages/shared/src/world/miami/street-lights';
import { lummusInput } from './lummus';

describe('Lummus Park street markers, seats and court posts', () => {
  it('preserves the full mapped walking width and a minimum three metres through each entrance', () => {
    const { park, routes, obstacles } = lummusInput();
    expect(LUMMUS_BENCHES).toHaveLength(30);
    expect(LUMMUS_ENTRIES.map(([name]) => name)).toEqual(['5', '6', '7', '8', '9', '10', '11', '12', '13', '14', '14 PL']);
    function clear(x: number, z: number) {
      const at = x + ', ' + z;
      expect(insideRing(park, x, z), at).toBe(true);
      let gap = Infinity;
      for (const { points, widthM } of routes) for (let i = 1; i < points.length; i++) {
        const a = points[i - 1]!, b = points[i]!;
        if (x < Math.min(a[0], b[0]) - 20 || x > Math.max(a[0], b[0]) + 20
          || z < Math.min(a[1], b[1]) - 20 || z > Math.max(a[1], b[1]) + 20) continue;
        gap = Math.min(gap, segDistance(x, z, ...a, ...b) - Math.max(1.5, widthM / 2));
      }
      expect(gap, at).toBeGreaterThan(0.6);
      expect(obstacles.every(([u, v]) => Math.hypot(x - u, z - v) > 1.3), at).toBe(true);
    }
    for (const u of shade.posts) for (const v of shade.rails) {
      const p = shadeLocal(u, v);
      clear(p.x, p.z);
    }
    for (const [, x, z] of LUMMUS_ENTRIES) clear(x, z);
    for (const [x, z, yaw] of LUMMUS_BENCHES) {
      for (const u of [-1.04, 0, 1.04]) clear(x + u * Math.cos(yaw), z - u * Math.sin(yaw));
    }
  });

  it('grounds each upright and each occupied site independently in world metres', () => {
    const pieces = promenadePieces();
    const locations = [
      ...LUMMUS_BENCHES.map(([x, z]) => miamiToWorld(x, z)),
      ...LUMMUS_ENTRIES.map(([, x, z]) => miamiToWorld(x, z)),
      miamiToWorld(shade.x, shade.z),
      ...LUMMUS_COURT_POSTS,
    ];
    expect(pieces).toHaveLength(86);
    for (const { x, z } of locations) {
      const piece = pieces.find(p => p.lift && Math.hypot(p.lift.x - x, p.lift.z - z) < 0.001);
      expect(piece).toBeDefined();
      expect(piece!.boxes![1]! - piece!.boxes![4]!).toBeLessThanOrEqual(0.001);
    }
  });
});
