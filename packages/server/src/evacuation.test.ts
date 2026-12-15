import { beforeAll, expect, it, onTestFinished } from 'vitest';
import { CHEETAH, CITY_WITH_BASE, initPhysics, SUPPLY_SITES, ZOMBIE_ZONE } from '@game/shared';
import { CURBS } from './evacuation';
import { Room } from './room';

beforeAll(() => initPhysics());

function setup() {
  const room = new Room(CITY_WITH_BASE, { mode: 'zombies' });
  onTestFinished(() => room.dispose());
  const id = room.addPlayer().id;
  const player = room.state(id)!;
  room.step();
  room.zombies.allies.clear();
  const enter = (wave: number) => {
    Object.assign(room.zombies.waves, { phase: 'wave', wave, resolved: 0, quota: 24, toSpawn: 1, nextAt: 99999 });
    room.zombies.step(++room.tick);
  };
  return { room, player, enter, id };
}

it('reserves at most seven real cars once and leaves the inside lane open', () => {
  const { room, player, enter, id } = setup();
  player.x = player.z = 1000;
  const owned = room.traffic.owned;
  for (const [wave, count] of [[3, 3], [4, 5], [6, 7]] as const) {
    enter(wave);
    enter(wave);
    expect([...owned].map((id) => room.sim.vehicles.get(id)!.x)).toHaveLength(count);
  }
  const slots = Object.values(CURBS).flat();
  for (const slot of slots) {
    const v = [...owned].map((id) => room.sim.vehicles.get(id)!).find((car) => car.x === slot.x && car.z === slot.z)!;
    expect(v.driver).toBeFalsy();
    expect(v.ai).toBeFalsy();
    const extent = CHEETAH.halfWidth * Math.abs(Math.cos(slot.yaw)) + CHEETAH.halfLength * Math.abs(Math.sin(slot.yaw));
    if (slot.roadblock) {
      expect(v.police).toBe(true);
      expect(v.x + extent).toBeLessThan(-53);
      expect(v.x - extent).toBeGreaterThan(-58);
    }
    for (const site of SUPPLY_SITES) expect(Math.hypot(v.x - site.x, v.z - site.z)).toBeGreaterThan(8);
  }
  expect(room.buildingFire.burningCount).toBe(2);
  const taken = [...owned][0]!;
  room.sim.vehicles.get(taken)!.driver = id;
  player.vehicle = taken;
  Object.assign(room.zombies.waves, { phase: 'over', nextAt: room.tick });
  room.zombies.step(++room.tick);
  expect(owned.size).toBe(0);
  expect(room.sim.vehicles.has(taken)).toBe(true);
  expect(room.buildingFire.burningCount).toBe(0);
});

it('skips visible or occupied bays, survivors and nearby builds without retrying on resume', () => {
  const { room, player, enter, id } = setup();
  player.x = -38;
  player.z = -233;
  room.zombies.barricades.panels.push({ id: 10, x: -38, y: 0, z: -206, yaw: 0, hp: 120 });
  const slot = CURBS['rolling-blackouts']![1]!;
  const blocked = room.traffic.parkForRun(slot.x, slot.z, slot.yaw, false);
  enter(3);
  enter(4);
  expect(room.buildingFire.burningCount).toBe(0);
  // Only the south curb, outside the 60 m exclusion zone, was free.
  const cars = [...room.traffic.owned];
  expect(cars).toHaveLength(2);
  expect(cars[0]).toBe(blocked);
  expect(room.sim.vehicles.get(cars[1]!)).toMatchObject(CURBS['rolling-blackouts']![0]!);
  room.resetConnection(id);
  Object.assign(player, { x: ZOMBIE_ZONE.x, z: ZOMBIE_ZONE.z });
  enter(4);
  expect(room.buildingFire.burningCount).toBe(0);
  expect([...room.traffic.owned]).toEqual(cars);
});
