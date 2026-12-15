import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics, PhysicsWorld } from '../../physics';
import { CITY_WITH_BASE } from '../military';
import { miamiToWorld as mi } from './frame';
import { COAST_PIECES } from './coast-data';
import { COAST_LANDINGS, MIAMI_CROSSINGS_DATA } from './crossings-data';
import { provideMiamiCoast } from './coast-provide';
import { decodeCrossings, miamiCrossings } from './crossings';
import { zoneCrossings } from './crossings-physics';
import { DECK_TOP } from './marina';

beforeAll(async () => {
  await initPhysics();
  provideMiamiCoast(COAST_PIECES, COAST_LANDINGS);
});

describe('walking a flat deck mesh', () => {
  // Miamarina's long pier is one ear-cut polygon at DECK_TOP: the sweep met its triangles' inner edges as slopes and
  // rode them up by up to 6 cm, and past 5 cm the controller lost the ground and its snap: left hovering (#1844).
  // Each line was one that ended hovering before the fix.
  it('never lifts a walker above the deck along Miamarina\'s pier', () => {
    const world = new PhysicsWorld(CITY_WITH_BASE);
    try {
      world.buildZone('miami', zoneCrossings(miamiCrossings(decodeCrossings(MIAMI_CROSSINGS_DATA))));
      for (const offset of [0.005, 0.3]) {
        const a = mi(-5204, -472.5 + offset);
        const b = mi(-5280, -507.6 + offset);
        world.addCharacter(1, a.x, DECK_TOP, a.z);
        world.placeCharacter(1, a.x, DECK_TOP, a.z);
        let p = { x: a.x, y: DECK_TOP, z: a.z };
        let top = -Infinity;
        const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) * 10);
        for (let i = 0; i < n; i++) {
          p = world.moveCharacter(1, (b.x - a.x) / n, (b.z - a.z) / n);
          top = Math.max(top, p.y);
        }
        // (Its inner edges still cost a walker a little ground: about 1% here, as before.)
        expect(Math.hypot(b.x - p.x, b.z - p.z)).toBeLessThan(1.5);
        expect(top).toBeLessThanOrEqual(DECK_TOP + 1e-3);
        expect(p.y).toBeCloseTo(DECK_TOP, 2);
        world.removeCharacter(1);
      }
    } finally {
      world.dispose();
    }
  });
});
