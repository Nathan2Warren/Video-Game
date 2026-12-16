import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics, PhysicsWorld } from '../../physics';
import { CITY_WITH_BASE } from '../military';
import { MIAMI_BLOCKOUT_DATA } from './blockout-data';
import { decodeBlockout } from './blockout';
import { BASIN_RADIUS, BayfrontBuilder, bayfrontParts, BAYWALK, PARK_PIERS, PEPPER, pepperLevels, walkWidth } from './bayfront-park';
import { shippedGround } from './shipped-ground.fixture';
import { liveGroundField } from './ground';
import { tileAt, tileKey } from './grid';
import { miamiToWorld as mi, navd88ToGameY } from './frame';
import { BlockoutColliders } from './blockout-physics';
import { provideMiamiCoast } from './coast-provide';
import { COAST_PIECES } from './coast-data';
import { COAST_LANDINGS, MIAMI_CROSSINGS_DATA } from './crossings-data';
import { decodeCrossings, miamiCrossings } from './crossings';
import { zoneCrossings } from './crossings-physics';
import { shippedHeroParts } from './hero-solids';

const data = decodeBlockout(MIAMI_BLOCKOUT_DATA);
const parkGround = () => shippedGround(`${(import.meta as unknown as { dirname: string }).dirname}/../../../../../assets/miami/ground`);
beforeAll(() => initPhysics());
describe('Bayfront Park walkable geometry', () => {
  it('builds the same park colliders before, during and after a live ground load', () => {
    const shipped = parkGround();
    const full = bayfrontParts(data, shipped);
    const live = liveGroundField();
    const center = mi(...PEPPER);
    const { tx, tz } = tileAt(center.x, center.z);
    const key = tileKey(tx, tz);
    live.pending = (k) => shipped.tiles.has(k) && !live.tiles.has(k);
    for (const loaded of [0, 1]) {
      if (loaded) live.tiles.set(key, shipped.tiles.get(key)!);
      const parts = bayfrontParts(data, live);
      expect(live.tiles.size).toBe(loaded);
      expect(parts).toHaveLength(full.length);
      for (const [i, p] of parts.entries()) {
        const expected = full[i]!;
        expect(p.key).toBe(expected.key);
        expect(p.tile).toBe(expected.tile);
        expect(p.hero!.vertices).toEqual(expected.hero!.vertices);
        expect(p.hero!.indices).toEqual(expected.hero!.indices);
      }
    }
  });

  it('exposes the rim and holds a level, shallow basin above the shipped terrain depression', () => {
    const field = parkGround();
    const b = new BayfrontBuilder(data, field, false);
    const { base, foot, water } = pepperLevels(b);
    const [x, z] = PEPPER;
    expect(base - b.ground(x, z)).toBeGreaterThan(1);
    for (let i = 0; i < 96; i++) {
      const a = i * Math.PI / 48;
      const grade = (r: number) => b.ground(x + r * Math.cos(a), z + r * Math.sin(a));
      expect(foot).toBeLessThan(grade(BASIN_RADIUS));
      expect(base).toBeGreaterThanOrEqual(grade(BASIN_RADIUS));
      for (let r = 0; r <= 23; r++) expect(grade(r)).toBeLessThan(base + 0.06);
    }
    const world = new PhysicsWorld(CITY_WITH_BASE);
    try {
      const center = mi(x, z);
      const all = new BlockoutColliders(data, shippedHeroParts(), field);
      world.buildZone('miami', zoneCrossings(miamiCrossings(decodeCrossings(MIAMI_CROSSINGS_DATA))));
      all.build(world, [center], 0, 180, 180);
      // The north approach crosses the steepest part of the bank.
      const crest = mi(-5373.38, 36);
      const apron = world.surfaceRay(crest.x, 5, crest.z, 0, -1, 0, 6)!;
      expect(5 - apron.t).toBeGreaterThan(b.ground(-5373.38, 36) + 0.044);
      for (const r of [0, 5.4, 13.8, 21.4, 23.9]) {
        const hit = world.surfaceRay(center.x + r, 5, center.z, 0, -1, 0, 6);
        expect(hit, 'basin at radius ' + r).toBeDefined();
        expect(5 - hit!.t).toBeCloseTo(water + (r > 23.43 ? 0.15 : -0.27), 2);
      }
    } finally {
      world.dispose();
    }
  });

  it('keeps the upper seating, lawn aisles and baywalk above the shipped terrain', () => {
    const field = parkGround();
    const b = new BayfrontBuilder(data, field, false);
    const world = new PhysicsWorld(CITY_WITH_BASE);
    try {
      world.buildZone('miami', zoneCrossings(miamiCrossings(decodeCrossings(MIAMI_CROSSINGS_DATA))));
      new BlockoutColliders(data, shippedHeroParts(), field).build(world, [mi(-5370, 60)], 0, 360, 360);
      // The shoulder on the west side of the amphitheater is higher than
      // the middle. The last row and both ends of the lawn must clear it.
      for (const r of [42.95, 44, 48, 58, 66.9, 68]) {
        const x = -5429.76 - r * Math.sin(65 * Math.PI / 180);
        const z = -136.66 - r * Math.cos(65 * Math.PI / 180);
        const p = mi(x, z);
        const hit = world.surfaceRay(p.x, 8, p.z, 0, -1, 0, 9)!;
        expect(8 - hit.t, 'amphitheater radius ' + r).toBeGreaterThan(b.ground(x, z) + 0.044);
      }
      // In particular the convex bank at the fountain, the flare behind the
      // north kiosks, and the dip south of the skyline arrival.
      let clearance = Infinity, step = 0;
      for (const z of [-141, -105, -48, -33, 36, 44, 56, 70.6, 75.5, 84, 98, 110, 180, 205, 231]) {
        const i = BAYWALK.findIndex((p) => p[1] >= z);
        const [x, a] = BAYWALK[i - 1]!, [u, c] = BAYWALK[i]!;
        const bank = x + (u - x) * (z - a) / (c - a);
        const end = walkWidth(z) + 3.97;
        for (let d = end; d > 0.6; d -= 0.25) {
          const p = mi(bank - d, z);
          const hit = world.surfaceRay(p.x, 1.8, p.z, 0, -1, 0, 3)!;
          const gap = 1.8 - hit.t - b.ground(bank - d, z);
          clearance = Math.min(clearance, gap);
          if (d === end) step = Math.max(step, gap);
        }
      }
      expect(clearance).toBeGreaterThan(0.044); // parkPaving offset over the terrain
      expect(step).toBeLessThan(0.18);
    } finally {
      world.dispose();
    }
  });

  it('loads bounded parts, checks the three crossings, bowl, decks and every 2 m of baywalk, then frees them', () => {
    provideMiamiCoast(COAST_PIECES, COAST_LANDINGS);
    const world = new PhysicsWorld(CITY_WITH_BASE);
    const parts = bayfrontParts(data, null);
    expect(parts.length).toBeGreaterThan(0);
    expect(parts.every((p) => p.triangles <= 200)).toBe(true);
    expect(new Set(parts.map((p) => p.key)).size).toBe(parts.length);
    const all = new BlockoutColliders(data, shippedHeroParts());
    world.buildZone('miami', zoneCrossings(miamiCrossings(decodeCrossings(MIAMI_CROSSINGS_DATA))));
    all.build(world, [mi(-5400, 0)], 0, 600);
    expect(parts.every((p) => world.hasZoneMesh('miami', p.key))).toBe(true);
    const down = (x: number, z: number, from = 10) => {
      const p = mi(x, z);
      const t = world.surfaceRay(p.x, from, p.z, 0, -1, 0, from + 1)?.t;
      if (t === undefined) throw new Error('Missing deck at ' + [x, z]);
      return from - t;
    };
    for (let i = 1; i < BAYWALK.length; i++) {
      const [x, z] = BAYWALK[i - 1]!,
        [u, v] = BAYWALK[i]!;
      const n = Math.ceil(Math.hypot(u - x, v - z) / 2);
      for (let j = 0; j < n; j++)
        expect(
          Math.abs(down(x + ((u - x) * j) / n - walkWidth(z + ((v - z) * j) / n) + 2.5, z + ((v - z) * j) / n) - navd88ToGameY(1.34))
        ).toBeLessThan(0.1);
    }
    for (const line of Object.values(PARK_PIERS))
      for (let i = 1; i < line.length; i++) {
        const [x, z] = line[i - 1]!,
          [u, v] = line[i]!;
        expect(down((x + u) / 2, (z + v) / 2)).toBeGreaterThan(0.6);
      }
    for (const [x, z, end] of [
      [-5555, -81, -5320],
      [-5535, 29, -5334],
      [-5508, 123, -5350],
    ] as const) {
      const p = mi(x, z);
      const obstacle = world.surfaceRay(p.x, 1.4, p.z, 1, 0, 0, end - x);
      expect(obstacle, 'park crossing ' + z + ' at ' + (x + (obstacle?.t ?? 0))).toBeNull();
    }
    const step = (r: number) => down(-5429.76 - r / Math.SQRT2, -136.66 - r / Math.SQRT2, 8);
    expect(step(22)).toBeGreaterThan(0.4);
    expect(step(40)).toBeGreaterThan(step(22));
    for (let i = 48; i < 66; i++) expect(Math.abs(step(i + 1) - step(i))).toBeLessThan(1 / 3);
    // Ray hits alone don't prove a route. Exercise the real controller
    // through both shelters and across the seawall at the marina landing.
    world.addCharacter(1, 0, 0, 0);
    const walk = (x: number, z: number, u: number, v: number, feet: number, tolerance = 0.3) => {
      const start = mi(x, z),
        end = mi(u, v);
      const steps = Math.round(Math.hypot(u - x, v - z) * 10);
      world.placeCharacter(1, start.x, feet, start.z);
      let error = Infinity,
        y = 0;
      for (let i = 0; i < steps; i++) {
        const p = world.moveCharacter(1, (u - x) / steps, (v - z) / steps);
        error = Math.hypot(p.x - end.x, p.z - end.z);
        y = p.y;
      }
      expect(error, 'walk to ' + [u, v]).toBeLessThan(tolerance);
      return y;
    };
    for (const z of [218, 229, 240]) expect(walk(-5330, z, -5311, z, 0.72)).toBeGreaterThan(0.6);
    // Start on the real slope below the deck. Starting at crest height can step over an exposed beam.
    for (const z of [218.34, 229.08, 240.14]) {
      const grade = down(-5330, z);
      expect(grade).toBeLessThan(0.25);
      expect(walk(-5330, z, -5311, z, grade)).toBeGreaterThan(0.6);
    }
    for (const [x, z, u, v] of [
      [-5288, -166, -5266, -156],
      [-5294, -155, -5270, -145],
      [-5304, -134, -5282, -124],
      [-5308, -123, -5287, -113],
    ] as const)
      expect(walk(x, z, u, v, 0.72)).toBeGreaterThan(0.6);
    expect(walk(-5394, -292, -5387, -308, 0)).toBeCloseTo(0.45, 1);
    expect(walk(-5441, -148, -5478, -185, 0.05, 2)).toBeGreaterThan(5.6);
    for (const [x, z, u] of [
      [-5555, -81, -5320],
      [-5535, 29, -5334],
      [-5508, 123, -5350],
    ] as const)
      walk(x, z, u, z, 0);
    world.freeZone('miami');
    expect(world.zoneMeshCount('miami')).toBe(0);
    world.dispose();
  });
});
