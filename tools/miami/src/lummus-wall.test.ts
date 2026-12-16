import { describe, expect, it } from 'vitest';
import { initPhysics, PhysicsWorld } from '../../../packages/shared/src/physics';
import { CITY_WITH_BASE } from '../../../packages/shared/src/world/military';
import { COAST_PIECES } from '../../../packages/shared/src/world/miami/coast-data';
import { provideMiamiCoast } from '../../../packages/shared/src/world/miami/coast-provide';
import { COAST_LANDINGS, MIAMI_CROSSINGS_DATA } from '../../../packages/shared/src/world/miami/crossings-data';
import { decodeCrossings, miamiCrossings } from '../../../packages/shared/src/world/miami/crossings';
import { zoneCrossings } from '../../../packages/shared/src/world/miami/crossings-physics';
import { miamiToWorld } from '../../../packages/shared/src/world/miami/frame';
import { miamiGroundY } from '../../../packages/shared/src/world/miami/ground';
import { LUMMUS_BENCHES, LUMMUS_DRESSING } from '../../../packages/shared/src/world/miami/lummus-view-data';
import { LUMMUS_WALL_HALF, LUMMUS_WALLS } from '../../../packages/shared/src/world/miami/lummus-wall';
import { shippedGround } from '../../../packages/shared/src/world/miami/shipped-ground.fixture';
import { segDistance } from '../../../packages/shared/src/world/miami/street-lights';
import { MIAMI_DATA_DIR, readLocal, type Pt } from './data';
import { lummusInput } from './lummus';

describe('access to the sand courts', () => {
  it('keeps the seating clear of the lamps, trunks, racks, benches, paths and courts', () => {
    const { obstacles, paths } = lummusInput();
    const access = paths.filter(p => p.points.some(([x, z]) => x > 60 && x < 160 && z > -500 && z < -120));
    const { items } = readLocal<{ items: { class: string; outline: Pt[] }[] }>('landuse.json');
    const pitches = items.filter(a => a.class === 'pitch' && a.outline.some(([x, z]) => x > 80 && x < 180 && z < -150 && z > -450));
    expect(pitches).toHaveLength(19);
    const rows = LUMMUS_DRESSING;
    const points = (numbers: number[], stride: number) =>
      Array.from({ length: numbers.length / stride }, (_, i): Pt => [numbers[i * stride]!, numbers[i * stride + 1]!]);
    const markers = [...obstacles, ...points(rows.bollards, 2), ...points(rows.showers, 3)];
    const large = [...LUMMUS_BENCHES, ...points(rows.racks, 3), ...points(rows.kiosks, 3)];
    for (const [k, run] of LUMMUS_WALLS.entries()) {
      if (k) {
        const end = LUMMUS_WALLS[k - 1]!.at(-1)!;
        expect(Math.hypot(run[0]!.x - end.x, run[0]!.z - end.z)).toBeGreaterThan(4.5);
      }
      for (const [i, b] of run.slice(1).entries()) {
        const a = run[i]!;
        const gap = (x: number, z: number) => segDistance(x, z, a.x, a.z, b.x, b.z) - LUMMUS_WALL_HALF;
        expect(markers.some(([x, z]) => gap(x, z) < 1.6)).toBe(false);
        expect(large.some(([x, z]) => gap(x, z) < 2.5)).toBe(false);
        // A circle enclosing this whole chord and its two ends.
        const x = (a.x + b.x) / 2, z = (a.z + b.z) / 2;
        const r = Math.hypot((b.x - a.x) / 2, (b.z - a.z) / 2, LUMMUS_WALL_HALF) + 0.03;
        for (const { outline } of pitches) for (const [j, p] of outline.entries()) {
          const q = outline[(j + 1) % outline.length]!;
          expect(segDistance(x, z, ...p, ...q) - r).toBeGreaterThan(1.5);
        }
        for (const { points, widthM } of access) for (let j = 1; j < points.length; j++) {
          if (segDistance(x, z, ...points[j - 1]!, ...points[j]!) < r + widthM / 2 + 1.5)
            throw new Error('Wall too near a walkover at ' + x + ', ' + z);
        }
      }
    }
  });

  it('stops at the stone, crosses through the gap and returns to the Beachwalk on shipped ground', async () => {
    provideMiamiCoast(COAST_PIECES, COAST_LANDINGS);
    await initPhysics();
    const field = shippedGround(MIAMI_DATA_DIR + '/ground');
    const lands = CITY_WITH_BASE.lands.map(l => l.zone === 'miami' ? { ...l, groundField: field } : l);
    const physics = new PhysicsWorld({ ...CITY_WITH_BASE, lands });
    try {
      physics.openZone('miami', zoneCrossings(miamiCrossings(decodeCrossings(MIAMI_CROSSINGS_DATA))));
      const start = miamiToWorld(93.5, -275.4), gap = miamiToWorld(92, -287);
      physics.fillZone('miami', [start, gap], Infinity, 20, 20);
      physics.addCharacter(1, start.x, miamiGroundY(start.x, start.z, field), start.z);
      const walk = (step: number) => {
        for (let i = 1; i < 60; i++) physics.moveCharacter(1, step, 0);
        return physics.moveCharacter(1, step, 0);
      };
      const stop = walk(0.1);
      expect(stop.x - start.x).toBeGreaterThan(2);
      expect(stop.x - start.x).toBeLessThan(3.2);
      physics.placeCharacter(1, gap.x, miamiGroundY(gap.x, gap.z, field), gap.z);
      expect(walk(0.1).x - gap.x).toBeCloseTo(6, 1);
      expect(walk(-0.1).x).toBeCloseTo(gap.x, 1);
    } finally {
      physics.dispose();
    }
  });
});
