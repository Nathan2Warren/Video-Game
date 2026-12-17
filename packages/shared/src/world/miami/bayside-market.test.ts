import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics, PhysicsWorld } from '../../physics';
import { CITY_WITH_BASE } from '../military';
import { miamiToWorld as mi, navd88ToGameY } from './frame';
import { COAST_PIECES } from './coast-data';
import { COAST_LANDINGS, MIAMI_CROSSINGS_DATA } from './crossings-data';
import { provideMiamiCoast } from './coast-provide';
import { decodeCrossings, miamiCrossings } from './crossings';
import { zoneCrossings } from './crossings-physics';
import { BlockoutColliders } from './blockout-physics';
import { MIAMI_BLOCKOUT_DATA } from './blockout-data';
import { decodeBlockout } from './blockout';
import { bayfrontParts } from './bayfront-park';
import { miamiGroundY, withMiamiGround } from './ground';
import { shippedGround } from './shipped-ground.fixture';
import { shippedHeroParts } from './hero-solids';
import { QUAY_LADDERS, QUAY_Y } from './bayside-quay';
import { harbourLayout } from './harbour';
import { DECK_TOP } from './marina';
import { MIAMI_FERRY_SITES } from './ferry-sites';
import { PLACES, resolvePlace } from '../places';
import { MIAMI_LISTED_PLACES } from './place-list';
import { ladderAhead } from '../dock-ladders';

beforeAll(async () => {
  await initPhysics();
  provideMiamiCoast(COAST_PIECES, COAST_LANDINGS);
});
describe('Baysight Marketplace and Miamarina', () => {
  it('retains the existing marina fleet, joins its ladders to the physics zone and leaves the pier heads accessible', () => {
    expect(QUAY_Y).toBeCloseTo(navd88ToGameY(0.662), 3);
    const layout = harbourLayout();
    const basin = mi(-5301.53, -412.34);
    const boats = layout.boats.filter((p) => Math.abs(p.x - basin.x) < 108 && Math.abs(p.z - basin.z) < 115);
    expect(boats.length).toBeGreaterThanOrEqual(Math.ceil(125 / 3));
    expect(layout.ladders.slice(0, QUAY_LADDERS.length)).toEqual(QUAY_LADDERS);
    expect(QUAY_LADDERS.length).toBeGreaterThan(10);
    for (const [i, p] of QUAY_LADDERS.entries()) {
      const q = QUAY_LADDERS[i - 1];
      if (q) expect(Math.hypot(q.x - p.x, q.z - p.z)).toBeLessThanOrEqual(60);
      expect(ladderAhead(layout.ladders, p.x + p.nx, p.z + p.nz, 1.5)).toEqual(p);
      expect(layout.landings.every((l) => Math.hypot(l.x - p.x, l.z - p.z) > 2.5)).toBe(true);
    }
    const arrivals = [...PLACES, ...MIAMI_LISTED_PLACES].filter((p) => p.id === 'bayside');
    expect(arrivals).toHaveLength(1);
    expect(resolvePlace(CITY_WITH_BASE, 'bayside', MIAMI_LISTED_PLACES)).toMatchObject(mi(-5289.3, -247.4));
    expect(arrivals[0]).toMatchObject({ ...mi(-5289.3, -247.4), look: mi(-5371.8, -267.6) });
  });

  it('keeps both arcades level above the shipped paving and the route from the quay open', () => {
    const field = shippedGround(`${(import.meta as unknown as { dirname: string }).dirname}/../../../../../assets/miami/ground`);
    const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
    const yaw = Math.atan2(49.73, 124.13);
    const at = (u: number, v: number) => mi(-5373 + u * Math.cos(yaw) - v * Math.sin(yaw), -256 + u * Math.sin(yaw) + v * Math.cos(yaw));
    const world = new PhysicsWorld(withMiamiGround(CITY_WITH_BASE, field));
    try {
      const center = at(0, 0);
      world.openZone('miami');
      world.fillZone('miami', [center], Infinity, 0, 150);
      new BlockoutColliders(d, shippedHeroParts(), field).build(world, [center], 0, 150, 150);
      const floor = (x: number, z: number) => 3.5 - world.surfaceRay(x, 3.5, z, 0, -1, 0, 5)!.t;
      const level = floor(center.x, center.z);
      expect(level - miamiGroundY(center.x, center.z, field)).toBeLessThan(0.2);
      for (const v of [-18.5, 0, 8.5]) {
        for (let u = -65; u <= 63; u += 4) {
          const { x, z } = at(u, v);
          expect(floor(x, z), 'arcade at ' + [u, v]).toBeCloseTo(level, 2);
          expect(level).toBeGreaterThan(miamiGroundY(x, z, field) + 0.044);
          expect(world.surfaceRay(x, 3.5, z, 0, 1, 0, 5)!.t + 3.5 - level).toBeGreaterThan(3.9);
        }
      }
      // The lower edge must clear the pedestrian paving without a high step.
      for (let u = -69; u <= 64; u++) {
        const { x, z } = at(u, -26.35);
        const step = floor(x, z) - miamiGroundY(x, z, field);
        expect(step).toBeGreaterThan(0.044);
        expect(step).toBeLessThan(0.25);
      }

      // Walk under the east pavilion and up the central passage, then back.
      const start = at(35, -30);
      let p = { ...start, y: floor(start.x, start.z) };
      world.addCharacter(1, p.x, p.y, p.z);
      for (const target of [at(0, -30), at(0, 9), at(0, -30), start]) {
        const gap = () => Math.hypot(target.x - p.x, target.z - p.z);
        const limit = Math.ceil(gap() * 12);
        for (let i = 0; i < limit && gap() > 0.1; i++) {
          const step = 0.1 / gap();
          p = world.moveCharacter(1, (target.x - p.x) * step, (target.z - p.z) * step);
        }
        expect(gap(), 'walk to ' + [target.x, target.z]).toBeLessThanOrEqual(0.1);
        expect(Math.abs(p.y - floor(p.x, p.z))).toBeLessThan(0.1);
      }
    } finally {
      world.dispose();
    }
  });

  it('walks from Biscayne through the arcade, follows the quay and boards w958820158 without teleporting', () => {
    const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
    const world = new PhysicsWorld(CITY_WITH_BASE);
    try {
      world.buildZone('miami', zoneCrossings(miamiCrossings(decodeCrossings(MIAMI_CROSSINGS_DATA))));
      const colliders = new BlockoutColliders(d, shippedHeroParts());
      colliders.build(world, [mi(-5380, -342)], 0, 600);
      expect(world.zoneLadders).toContain(QUAY_LADDERS[0]);
      const ferry = MIAMI_FERRY_SITES.bayside;
      // The quay and the piled deck stay level. Only the ferry gangway rises between them.
      // Check the full two-panel profile across its width, with no obstruction above it.
      for (const dz of [-1, 0, 1]) {
        for (let dx = -2; dx <= 9; dx += 0.5) {
          const height = Math.max(0, Math.min(dx * 0.2, (8 - dx) / 11));
          expect(world.standingAt(ferry.x + dx, ferry.z + dz).feet).toBeCloseTo(height, 2);
        }
      }
      const parts = bayfrontParts(d, null).filter((p) => p.key <= -110000);
      expect(parts.length).toBeGreaterThan(0);
      expect(parts.every((p) => p.triangles <= 200 && world.hasZoneMesh('miami', p.key))).toBe(true);
      const route = [
        [-5575, -270],
        [-5453, -270],
        [-5436, -281.23],
        [-5373, -256],
        [-5362, -279],
        [-5318, -263.6],
        [-5311, -258],
        [-5304, -259],
        [-5299.5, -268],
        [-5298, -292.7],
        [-5283, -306.8],
        [-5264, -309],
        [-5249.5, -340],
        [-5247.5, -347],
        [-5228.7, -387],
        [-5225.3, -397.6],
        [-5213, -421],
        [-5194.1, -462.4],
        [-5198.35, -464.37],
        [-5204, -472.5],
        [-5288, -511.3],
        [-5314, -510.8],
      ] as const;
      let p = mi(...route[0]),
        floor = 0;
      world.addCharacter(1, p.x, 0, p.z);
      world.placeCharacter(1, p.x, 0, p.z);
      for (const [x, z] of route.slice(1)) {
        const target = mi(x, z),
          dx = target.x - p.x,
          dz = target.z - p.z,
          n = Math.ceil(Math.hypot(dx, dz) * 10);
        for (let i = 0; i < n; i++) {
          const step = world.moveCharacter(1, dx / n, dz / n);
          p = step;
          floor = step.y;
        }
        expect(Math.hypot(target.x - p.x, target.z - p.z), 'walk to ' + [x, z]).toBeLessThan(0.5);
      }
      expect(floor).toBeCloseTo(DECK_TOP, 1);
      world.freeZone('miami');
      expect(world.zoneMeshCount('miami')).toBe(0);
      expect(world.zoneLadders).toHaveLength(0);
    } finally {
      world.dispose();
    }
  });
});
