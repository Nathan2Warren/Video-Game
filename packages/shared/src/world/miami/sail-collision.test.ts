import { beforeAll, describe, expect, it } from 'vitest';
import { createAircraft, NO_PILOT, stepAircraft } from '../../aircraft';
import { VehicleModel } from '../../boat';
import { TICK_DT } from '../../constants';
import { initPhysics, PhysicsWorld } from '../../physics';
import { CITY_WITH_BASE } from '../military';
import { MIAMI_BLOCKOUT_DATA } from './blockout-data';
import { decodeBlockout } from './blockout';
import { BlockoutColliders, blockoutColliderParts, blockoutTileMesh, type ZoneMeshHost } from './blockout-physics';
import { miamiBaseY } from './ground';
import { miamiToWorld } from './frame';
import { heroPartsOf } from './hero-solids';
import { MIAMI_HERO_FOOTPRINTS, MIAMI_HERO_RECORDS } from './hero-data';
import { polySource } from './poly-source';
import { SAIL_ID } from './sail-profile-data';

const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
const b = d.ids.indexOf(SAIL_ID);
const here = miamiToWorld(-5657, 478);
const base = miamiBaseY(d, b);
const heroes = heroPartsOf({ records: MIAMI_HERO_RECORDS, footprints: MIAMI_HERO_FOOTPRINTS });
beforeAll(() => initPhysics());

describe('sail collision and tile lifetime', () => {
  it('streams the same indexed surfaces in small prediction steps and a single room build', () => {
    const parts = blockoutColliderParts(d).filter((p) => p.buildings.includes(b));
    const tile = parts[0]!.tile;
    const expected = blockoutTileMesh(d, tile, [b], undefined, null, 'resolved');
    expect(parts.reduce((n, p) => n + p.triangles * 3, 0)).toBe(expected.indices.length);
    const stream = (budget: number) => {
      const decoded = decodeBlockout(MIAMI_BLOCKOUT_DATA);
      const colliders = new BlockoutColliders(decoded, heroes);
      const loaded = new Set<number>();
      const chunks = new Map<number, Float32Array>();
      const world: ZoneMeshHost = {
        zoneOpen: () => true, zoneEpoch: () => 1, zoneMeshCount: () => loaded.size,
        hasZoneMesh: (_, k) => loaded.has(k), removeZoneMesh: (_, k) => loaded.delete(k),
        addZoneMesh: (_, mesh) => {
          loaded.add(mesh.key);
          if (!parts.some((p) => p.key === mesh.key)) return true;
          expect([mesh.x, mesh.z]).toEqual([expected.x, expected.z]);
          // The builder reuses its scratch buffers on the very next part.
          const triangles = new Float32Array(mesh.indices.length * 3);
          mesh.indices.forEach((v, i) => triangles.set(mesh.vertices.subarray(v * 3, v * 3 + 3), i * 3));
          chunks.set(mesh.key, triangles);
          return true;
        },
      };
      for (let i = 0; i < 300 && chunks.size < parts.length; i++) colliders.build(world, [here], budget, 0, 120);
      expect(chunks.size).toBe(parts.length);
      return parts.map((p) => chunks.get(p.key)!);
    };
    const room = stream(100000), client = stream(200);
    let offset = 0;
    room.forEach((triangles, i) => {
      expect(client[i]).toEqual(triangles);
      const match = triangles.every((v, j) => v === expected.vertices[expected.indices[offset + Math.floor(j / 3)]! * 3 + j % 3]);
      expect(match).toBe(true);
      offset += triangles.length / 3;
    });
  });

  it('clears both former corners in flight, keeps the deck solid and survives a partial unload and cut', () => {
    const world = new PhysicsWorld(CITY_WITH_BASE);
    const colliders = new BlockoutColliders(d, heroes);
    const parts = blockoutColliderParts(d).filter((p) => p.buildings.includes(b));
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every((p) => p.triangles <= 200)).toBe(true);
    const loaded = () => parts.filter((p) => world.hasZoneMesh('miami', p.key)).length;
    const build = () => colliders.build(world, [here], 100000, 0, 120);
    world.buildZone('miami');
    try {
      for (let i = 0; i < 100 && !loaded(); i++) colliders.build(world, [here], 200, 0, 120);
      expect(loaded()).toBe(1);
      expect(colliders.exclude(world, b)).toBe(true);
      build();
      expect(loaded()).toBe(0);
      expect(colliders.include(world, b)).toBe(true);
      expect(loaded()).toBe(parts.length);
      const deck = miamiToWorld(-5675, 481);
      const hit = world.surfaceRay(deck.x, base + 245, deck.z, 0, -1, 0, 60);
      expect(245 - hit!.t).toBeCloseTo(209, 0);
      for (const direction of [-1, 1]) {
        const through = (x: number, y: number) => {
          const start = miamiToWorld(x, 478 - direction * 34);
          return world.surfaceRay(start.x, base + y, start.z, 0, 0, direction, 68);
        };
        for (const height of [214, 226, 236]) {
          expect(through(-5682, height)).toBeNull();
          expect(through(-5594, height)).toBeNull();
          expect(through(-5641, height)).not.toBeNull();
        }
      }
      const fly = (east: number, height: number) => {
        const start = miamiToWorld(east, 540);
        const heli = createAircraft(99, start.x, start.z, 0, VehicleModel.BlackHawk, base + height);
        heli.speed = 30;
        heli.steer = 1;
        heli.vy = 0;
        for (let i = 0; i < 180 && heli.z > here.z - 36; i++) stepAircraft(heli, { ...NO_PILOT, forward: 1 }, TICK_DT, true, world);
        return heli.z - here.z;
      };
      expect(fly(-5682, 226)).toBeLessThan(-35);
      expect(fly(-5594, 236)).toBeLessThan(-35);
      expect(fly(-5641, 226)).toBeGreaterThan(-25);
      colliders.trim(world, [{ x: 0, z: 0 }], 120);
      expect(loaded()).toBe(0);
      build();
      expect(loaded()).toBe(parts.length);
      expect(colliders.exclude(world, b)).toBe(true);
      expect(world.surfaceRay(deck.x, base + 245, deck.z, 0, -1, 0, 60)).toBeNull();
      colliders.include(world, b);
      expect(loaded()).toBe(parts.length);
    } finally {
      world.freeZone('miami');
    }
  }, 30000);

  it('fractures deterministic stepped volumes under the existing chunk limit', () => {
    const source = polySource(d);
    const prisms = source.prisms(b);
    expect(prisms.length).toBeGreaterThan(3);
    expect(Math.max(...prisms.map((p) => p.top))).toBe(250.2);
    const cut = source.fracture(b, 100);
    expect(cut.over).toBe(false);
    expect(cut.chunks.length).toBeGreaterThan(0);
    expect(source.fracture(b, 100).chunks).toEqual(cut.chunks);
  });
});
