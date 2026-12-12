import { afterAll, beforeAll, expect, it } from 'vitest';
import { Buttons, CITY_WITH_BASE, initPhysics, miamiToWorld, MoveMode, navd88ToGameY, TICK_HZ } from '@game/shared';
import { Room } from './room';

let room: Room;
beforeAll(async () => {
  await initPhysics();
  room = new Room(CITY_WITH_BASE, { traffic: 0, peds: 0 });
});
afterAll(() => room.dispose());

const starts = [
  { place: 'macarthur', deck: 'macarthur-eb', car: 42, at: miamiToWorld(-4936.2, -1363) },
  { place: 'venetian', deck: 'venetian', car: 43, at: miamiToWorld(-5360, -1629) },
  { place: 'rickenbacker', deck: 'rickenbacker-eb', car: 45, at: miamiToWorld(-7205.4, 2754.6) },
];

it.each(starts)('lets a new arrival at $place walk to the parked car and drive straight ahead', async ({ place, deck, car, at }) => {
  await room.prepareStart(place);
  const start = room.startAt(place)!;
  expect(start).toBeTruthy();
  expect(start.sea).toBe(false);
  expect(Math.hypot(start.x - at.x, start.z - at.z)).toBeLessThan(1);
  if (place === 'macarthur') expect(Math.abs(start.y - navd88ToGameY(22.204))).toBeLessThan(0.2);

  const { sim } = room;
  const { id } = room.addPlayer(start);
  let seq = 0;
  const input = (moveZ: number, yaw: number, buttons = 0) => {
    room.receiveInputs(id, [{ seq: ++seq, moveX: 0, moveZ, yaw, buttons }]);
    room.step();
  };
  const onRoad = (p: { x: number; y: number; z: number; yaw: number }) => {
    const road = sim.physics.viaductUnder(p.x, p.z, p.y)!;
    expect(road).toBeDefined();
    expect(sim.physics.viaducts.viaducts[road.viaduct]!.id).toBe('miami:' + deck);
    expect(Math.abs(p.y - road.h)).toBeLessThan(0.2);
    expect(-Math.sin(p.yaw) * road.dx - Math.cos(p.yaw) * road.dz).toBeGreaterThan(0.99);
    return road;
  };

  try {
    // Cars parked before the zone wakes settle on the newly loaded deck in the first second.
    for (let i = 0; i < TICK_HZ; i++) input(0, start.yaw);
    const p = sim.players.get(id)!;
    const from = onRoad(p);
    const v = sim.vehicles.get(car)!;
    const parked = onRoad(v);
    expect(parked.along - from.along).toBeCloseTo(8, 0);
    if (place === 'venetian') expect(parked.lateral).toBeGreaterThan(0); // Two-way, eastbound on the right.

    const toward = Math.atan2(p.x - v.x, p.z - v.z);
    for (let i = 0; i < 2 * TICK_HZ && Math.hypot(p.x - v.x, p.z - v.z) > 2.9; i++) {
      input(-1, toward);
      expect(p.mode ?? MoveMode.Walk).toBe(MoveMode.Walk);
    }
    input(0, toward, Buttons.Use);
    expect(v.driver).toBe(id);
    for (let i = 0; i < 3 * TICK_HZ; i++) input(-1, v.yaw);
    expect(onRoad(v).along - parked.along).toBeGreaterThan(25);
  } finally {
    room.removePlayer(id);
  }
});
