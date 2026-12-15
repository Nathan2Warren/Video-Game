import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { CITY_WITH_BASE, createVehicle, initPhysics, MAX_HEALTH, miamiCellOf, miamiToWorld, TICK_DT } from '@game/shared';
import { furnitureCellKey } from '@game/shared/miami-furniture-physics';
import { OCEAN_DRIVE_CAFES, odCafeTables } from '@game/shared/miami-ocean-drive-cafes';
import { furnitureRecordsOf, MIAMI_FURNITURE_KINDS, MIAMI_SHELTER, type MiamiFurnitureKind, type MiamiFurnitureRecords } from '@game/shared/miami-tables';
import { Room } from './room';

beforeAll(() => initPhysics());

const quiet = { traffic: 0, peds: 0, police: false, marine: false, dogs: 0, truck: false, smuggling: false, warships: 0, miamiLingerSeconds: 3 } as const;

/** The committed poses (packet-local rows [x, z, yaw, kind, variant, mapped]) as world-frame records. */
function records(): MiamiFurnitureRecords {
  const src = JSON.parse(readFileSync(join(__dirname, '../../../assets/miami/street-furniture-poses.json'), 'utf8')) as { items: [number, number, number, number, number, number][] };
  return furnitureRecordsOf(
    src.items.map(([x, z, yaw, kind, variant, mapped]) => {
      const w = miamiToWorld(x, z);
      return { x: w.x, z: w.z, yaw, kind: MIAMI_FURNITURE_KINDS[kind]!, variant, mapped: mapped === 1 };
    }),
  );
}

/** The record of `kind` nearest (x, z). */
function nearest(r: MiamiFurnitureRecords, kind: MiamiFurnitureKind, x: number, z: number): { x: number; z: number; yaw: number } {
  const k = MIAMI_FURNITURE_KINDS.indexOf(kind);
  let best = -1;
  let bestD = Infinity;
  for (let i = 0; i < r.count; i++) {
    if (r.kind[i] !== k) continue;
    const d = Math.hypot(r.x[i]! - x, r.z[i]! - z);
    if (d < bestD) [best, bestD] = [i, d];
  }
  return { x: r.x[best]!, z: r.z[best]!, yaw: r.yaw[best]! };
}

describe('Miami street furniture colliders (#1442)', () => {
  it('builds solid furniture round a player on wake, stops a car at a shelter and a walker at a hydrant, lets them through a bench, and frees it all on sleep', async () => {
    const recs = records();
    const room = new Room(CITY_WITH_BASE, { ...quiet, miamiFurniture: () => Promise.resolve(recs) });
    const physics = room.sim.physics;
    const idle = physics.colliderCount;
    // The Washington Avenue shelter by Española Way (the `bus-shelter` place link's).
    const near = miamiToWorld(-70, -867);
    const shelter = nearest(recs, 'bus-shelter', near.x, near.z);
    // Local -z (rotation.y = yaw) points at the street.
    const toStreet = { x: -Math.sin(shelter.yaw), z: -Math.cos(shelter.yaw) };
    await room.prepareStart('washington-ave');
    const p = room.addPlayer({ x: shelter.x + toStreet.x * 8, z: shelter.z + toStreet.z * 8, yaw: 0 });
    // (At least a second: the zone wakes on the first tick, and its furniture records load between ticks.)
    for (let i = 0; i < 1500 && (i < 30 || !room.miami.filled); i++) {
      room.step();
      if (i % 20 === 0) await new Promise((r) => setImmediate(r));
    }
    expect(room.miami.filled).toBe(true);
    expect(room.miami.tiles.furniture.loaded).toBeGreaterThan(0);
    // Only the tiles round the player: a small share of Miami's.
    expect(room.miami.tiles.furniture.loaded).toBeLessThan(room.miami.tiles.furniture.total / 4);
    const cell = miamiCellOf(shelter.x, shelter.z);
    expect(physics.hasZoneMesh('miami', furnitureCellKey(cell.cx, cell.cz))).toBe(true);

    // A walker aimed at a hydrant is held off it.
    const hydrant = nearest(recs, 'hydrant', shelter.x, shelter.z);
    // Walks at an item from `start` m off on its street side (its local -z), straight at it; the nearest it came.
    const walk = (to: { x: number; z: number; yaw: number }, start: number): number => {
      const sim = room.sim;
      const s = sim.players.get(p.id)!;
      const ux = Math.sin(to.yaw);
      const uz = Math.cos(to.yaw);
      // Facing +local z (into the item): yaw 0 faces -z, so facing (ux, uz) is atan2(-ux, -uz).
      const face = Math.atan2(-ux, -uz);
      sim.setPlayer(p.id, { x: to.x - ux * start, y: s.y, z: to.z - uz * start, vx: 0, vz: 0, yaw: face, vehicle: 0, health: MAX_HEALTH });
      let closest = Infinity;
      for (let t = 0; t < 90; t++) {
        sim.applyInput(p.id, { seq: 10_000 + t, moveX: 0, moveZ: -1, yaw: face, buttons: 0 }, TICK_DT);
        const q = sim.players.get(p.id)!;
        closest = Math.min(closest, Math.hypot(q.x - to.x, q.z - to.z));
      }
      return closest;
    };
    expect(Math.hypot(hydrant.x - shelter.x, hydrant.z - shelter.z)).toBeLessThan(200);
    expect(walk(hydrant, 2)).toBeGreaterThan(0.3);
    // A bench is walk-through (flagged non-solid): the walker passes over its spot.
    const bench = nearest(recs, 'bench', shelter.x, shelter.z);
    expect(walk(bench, 2)).toBeLessThan(0.2);

    // A car driven from the street at the shelter stops at it (its back wall, under the roof), not through it.
    const yaw = Math.atan2(toStreet.x, toStreet.z);
    const from = { x: shelter.x + toStreet.x * 7, z: shelter.z + toStreet.z * 7 };
    room.sim.setVehicle({ ...createVehicle(9, from.x, from.z, yaw), speed: 10 });
    const hit = physics.sweepBox(9, from.x, from.z, yaw, -toStreet.x * 10, -toStreet.z * 10);
    expect(hit).not.toBeNull();
    expect(hit!.fraction * 10).toBeLessThan(7 + MIAMI_SHELTER.backZ);
    // It's the shelter that stops it: without its cell's mesh the same run goes farther (or clean through).
    physics.removeZoneMesh('miami', furnitureCellKey(cell.cx, cell.cz));
    const clear = physics.sweepBox(9, from.x, from.z, yaw, -toStreet.x * 10, -toStreet.z * 10);
    expect(clear === null || clear.fraction > hit!.fraction + 0.05).toBe(true);
    room.sim.removeVehicle(9);

    // Everyone leaves: once the zone sleeps, every furniture mesh is gone.
    room.removePlayer(p.id);
    for (let i = 0; i < Math.round((quiet.miamiLingerSeconds + 2) / TICK_DT); i++) room.step();
    expect(room.miami.active).toBe(false);
    expect(physics.hasZoneMesh('miami', furnitureCellKey(cell.cx, cell.cz))).toBe(false);
    expect(physics.colliderCount).toBe(idle);
    room.dispose();
  }, 180_000);

  it('makes Ocean Drive\'s café tables and hostess stands solid and leaves the chairs walk-through (#1449 AC10)', async () => {
    const recs = records();
    const room = new Room(CITY_WITH_BASE, { ...quiet, miamiFurniture: () => Promise.resolve(recs) });
    const physics = room.sim.physics;
    // The four-chair group nearest the middle of 8th Street's block (the `ocean-drive` place link's; 7th to 8th has only
    // kerbside two-tops since the widened kerb, so the nearest stands within a block of it).
    const fours = odCafeTables(OCEAN_DRIVE_CAFES).filter((t) => t.chairs.length === 4);
    const table = fours.reduce((a, t) => (Math.abs(t.z + 330) < Math.abs(a.z + 330) ? t : a));
    expect(Math.abs(table.z + 330)).toBeLessThan(120);
    const at = miamiToWorld(table.x, table.z);
    await room.prepareStart('ocean-drive');
    const p = room.addPlayer({ x: at.x + 6, z: at.z, yaw: 0 });
    for (let i = 0; i < 1500 && (i < 30 || !room.miami.filled); i++) {
      room.step();
      if (i % 20 === 0) await new Promise((r) => setImmediate(r));
    }
    expect(room.miami.filled).toBe(true);
    const cell = miamiCellOf(at.x, at.z);
    expect(physics.hasZoneMesh('miami', furnitureCellKey(cell.cx, cell.cz))).toBe(true);
    // Walks at (x, z) from 2.5 m off along (dx, dz); the nearest it came.
    const walk = (x: number, z: number, dx: number, dz: number): number => {
      const sim = room.sim;
      const s = sim.players.get(p.id)!;
      const face = Math.atan2(-dx, -dz);
      sim.setPlayer(p.id, { x: x - dx * 2.5, y: s.y, z: z - dz * 2.5, vx: 0, vz: 0, yaw: face, vehicle: 0, health: MAX_HEALTH });
      let closest = Infinity;
      for (let t = 0; t < 90; t++) {
        sim.applyInput(p.id, { seq: 20_000 + t, moveX: 0, moveZ: -1, yaw: face, buttons: 0 }, TICK_DT);
        const q = sim.players.get(p.id)!;
        closest = Math.min(closest, Math.hypot(q.x - x, q.z - z));
      }
      return closest;
    };
    // Along the band (travel's heading), so the walk meets only this group.
    const [dx, dz] = [Math.sin(table.yaw), Math.cos(table.yaw)];
    expect(walk(at.x, at.z, dx, dz)).toBeGreaterThan(0.3);
    // A chair isn't solid: a walker crossing its spot (square to the line from the table) passes over it.
    const chair = miamiToWorld(table.chairs[0]!.x, table.chairs[0]!.z);
    const l = Math.hypot(chair.x - at.x, chair.z - at.z);
    const [rx, rz] = [(chair.x - at.x) / l, (chair.z - at.z) / l];
    expect(walk(chair.x, chair.z, -rz, rx)).toBeLessThan(0.2);
    // A tight sidewalk's kerbside two-top is solid too (its own, smaller cylinder).
    const row = odCafeTables(OCEAN_DRIVE_CAFES).filter((t) => t.kerbside);
    const small = row.reduce((a, t) => (Math.hypot(t.x - table.x, t.z - table.z) < Math.hypot(a.x - table.x, a.z - table.z) ? t : a));
    const sat = miamiToWorld(small.x, small.z);
    const scell = miamiCellOf(sat.x, sat.z);
    expect(physics.hasZoneMesh('miami', furnitureCellKey(scell.cx, scell.cz))).toBe(true);
    expect(walk(sat.x, sat.z, Math.sin(small.yaw), Math.cos(small.yaw))).toBeGreaterThan(0.3);
    room.removePlayer(p.id);
    room.dispose();
  }, 180_000);
});
