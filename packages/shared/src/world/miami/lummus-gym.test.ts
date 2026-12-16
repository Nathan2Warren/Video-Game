import { beforeAll, describe, expect, it } from 'vitest';
import { CROSSING_BOX, initPhysics, PhysicsWorld } from '../../physics';
import { CITY_WITH_BASE } from '../military';
import { COAST_PIECES } from './coast-data';
import { provideMiamiCoast } from './coast-provide';
import { COAST_LANDINGS, MIAMI_CROSSINGS_DATA } from './crossings-data';
import { decodeCrossings, miamiCrossings } from './crossings';
import { zoneCrossings } from './crossings-physics';
import { tileAt, tileKey } from './grid';
import { miamiGroundY } from './ground';
import { gymPoint, LUMMUS_GYM as gym, WEIGHT_STATIONS } from './lummus-gym';
import { miamiToWorld } from './frame';
import { NINTH_SHADE, shadeLocal } from './lummus-promenade-data';
import { gymPieces, weightPieces } from './lummus-gym-physics';
import { shippedGround } from './shipped-ground.fixture';

const field = shippedGround((import.meta as unknown as { dirname: string }).dirname + '/../../../../../assets/miami/ground');

beforeAll(async () => {
  provideMiamiCoast(COAST_PIECES, COAST_LANDINGS);
  await initPhysics();
});

describe('Muscle Beach at 9th Street (#1533)', () => {
  it('lifts all eight fixtures separately on their own tile and leaves the pad at grade', () => {
    const pieces = gymPieces();
    expect(pieces).toHaveLength(gym.equipment.length);
    for (const [i, { u, v, part }] of gym.equipment.entries()) {
      const p = gymPoint(u, v);
      const { tx, tz } = tileAt(p.x, p.z);
      const piece = pieces[i]!;
      expect(piece.lift).toEqual(p);
      expect(piece.tile).toBe(tileKey(tx, tz));
      const boxes = piece.boxes!;
      expect(boxes.length).toBe(piece.cost * CROSSING_BOX);
      expect(piece.cost).toBeGreaterThan(0);
      for (let k = 0; k < boxes.length; k += CROSSING_BOX) {
        const ground = miamiGroundY(boxes[k]!, boxes[k + 2]!, field);
        const offset = miamiGroundY(p.x, p.z, field) - ground;
        expect(Math.abs(offset), part).toBeLessThan(0.05);
        expect(boxes[k + 10]).toBe(part === 'bench' ? 1 : 0);
      }
    }
  });

  it('aligns the heavy weights and both lockers with their individual sand heights', () => {
    const pieces = weightPieces();
    const solid = WEIGHT_STATIONS.filter(([part]) => !['kettle', 'dumbbell', 'plates', 'ropes'].includes(part));
    expect(pieces).toHaveLength(solid.length);
    for (const [i, [part, u, v]] of solid.entries()) {
      const p = gymPoint(u, v), piece = pieces[i]!;
      expect(piece.lift).toEqual(p);
      const { tx, tz } = tileAt(p.x, p.z);
      expect(piece.tile).toBe(tileKey(tx, tz));
      const boxes = piece.boxes!;
      for (let j = 0; j < boxes.length; j += CROSSING_BOX) {
        const grade = miamiGroundY(p.x, p.z, field) - miamiGroundY(boxes[j]!, boxes[j + 2]!, field);
        expect(Math.abs(grade), part).toBeLessThan(0.05);
      }
    }
  });

  it('walks the sand aisle and under the arch and bars on shipped terrain, stopping at the tree', () => {
    const lands = CITY_WITH_BASE.lands.map(l => l.zone === 'miami' ? { ...l, groundField: field } : l);
    const physics = new PhysicsWorld({ ...CITY_WITH_BASE, lands });
    try {
      physics.buildZone('miami', zoneCrossings(miamiCrossings(decodeCrossings(MIAMI_CROSSINGS_DATA))));
      const c = gymPoint(0, 0);
      physics.addCharacter(1, c.x, miamiGroundY(c.x, c.z, field), c.z);
      const walk = (u: number, v: number, endU: number, endV: number, point = gymPoint) => {
        const a = point(u, v), b = point(endU, endV);
        physics.placeCharacter(1, a.x, miamiGroundY(a.x, a.z, field), a.z);
        const n = Math.ceil(Math.hypot(endU - u, endV - v) / 0.1);
        const step = () => physics.moveCharacter(1, (b.x - a.x) / n, (b.z - a.z) / n);
        let p = step();
        for (let i = 1; i < n; i++) p = step();
        return Math.hypot(p.x - b.x, p.z - b.z);
      };
      expect(walk(-9, 0, 9, 0)).toBeLessThan(0.2);
      expect(walk(9, 0, -9, 0)).toBeLessThan(0.2);
      const [tree, arch, bars] = gym.equipment;
      expect(walk(arch.u, arch.v + 3, arch.u, arch.v - 3)).toBeLessThan(0.2);
      expect(walk(bars.u - 2, bars.v + 0.7, bars.u + 2, bars.v + 0.7)).toBeLessThan(0.2);
      const gap = walk(tree.u - 2.5, tree.v, tree.u, tree.v);
      expect(gap).toBeGreaterThan(0.58);
      expect(gap).toBeLessThan(0.8);

      // From the exercise mats, cross the front of all five stations and pass between the lockers.
      expect(walk(-12, -10.35, 6, -10.35)).toBeLessThan(0.2);
      expect(walk(-1.9, -10, -1.9, -18.6)).toBeLessThan(0.2);
      expect(walk(-5.75, -13, -5.75, -16)).toBeGreaterThan(1.45);
      expect(walk(-3.35, -10, -3.35, -12.65)).toBeGreaterThan(0.7);

      const pavilion = (u: number, v: number) => {
        const p = shadeLocal(u, v);
        return miamiToWorld(p.x, p.z);
      };
      expect(walk(-9, 0, 9, 0, pavilion)).toBeLessThan(0.2);
      expect(walk(0, -5, 0, 5, pavilion)).toBeLessThan(0.2);
      const post = NINTH_SHADE.posts[0];
      expect(walk(post, 0, post, NINTH_SHADE.rails[1], pavilion)).toBeGreaterThan(0.49);
    } finally {
      physics.dispose();
    }
  });
});
