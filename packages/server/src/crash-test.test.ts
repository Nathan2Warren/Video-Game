import { beforeAll, describe, expect, it } from 'vitest';
import { CITY_WITH_BASE, CRASH_TEST, CRASH_TEST_PLACE, initPhysics, isDown, TICK_HZ } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

describe('crash-test link', () => {
  it('sends a parked car down the runway at whoever came by the link, throws them, and parks the car again', () => {
    const room = new Room(CITY_WITH_BASE);
    const start = room.startAt(CRASH_TEST_PLACE)!;
    expect(start).toMatchObject({ crashTest: true });
    expect(Math.hypot(start.x - CRASH_TEST.x, start.z - CRASH_TEST.z)).toBeLessThan(2);
    const me = room.addPlayer(start);
    // Someone who came another way, standing on the mark too: no car is sent for them.
    const other = room.addPlayer({ ...start, x: start.x + 1, crashTest: false });
    let seq = 0;
    let downAt = 0;
    let carId = 0;
    // Nothing comes while they haven't touched the controls (their world may still be loading).
    for (let i = 0; i < 8 * TICK_HZ; i++) {
      for (const p of [me, other]) room.receiveInputs(p.id, [{ seq: ++seq, moveX: 0, moveZ: 0, yaw: start.yaw, buttons: 0, view: room.tick }]);
      room.step();
    }
    expect([...room.sim.vehicles.values()].some((v) => Math.abs(v.speed) > 10)).toBe(false);
    // They look round, and the car comes a few seconds later.
    const look = start.yaw + 0.3;
    for (let i = 0; i < 12 * TICK_HZ && !downAt; i++) {
      for (const p of [me, other]) room.receiveInputs(p.id, [{ seq: ++seq, moveX: 0, moveZ: 0, yaw: look, buttons: 0, view: room.tick }]);
      room.step();
      for (const v of room.sim.vehicles.values()) if (!carId && Math.abs(v.speed) > 10 && Math.abs(v.x - start.x) < 1) carId = v.id;
      if (isDown(room.state(me.id)!)) downAt = room.tick;
    }
    expect(carId).toBeGreaterThan(0);
    expect(downAt).toBeGreaterThan(0);
    // Thrown on down the runway, the way the car was going, and not run over again: the car brakes.
    for (let i = 0; i < 3 * TICK_HZ; i++) room.step();
    expect(room.state(me.id)!.z).toBeLessThan(start.z - 4);
    expect(room.state(me.id)!.health).toBeGreaterThan(0);
    expect(Math.abs(room.sim.vehicles.get(carId)!.speed)).toBeLessThan(0.5);
    // They leave: no more cars, and this one is back where it was parked a few seconds later.
    room.removePlayer(me.id);
    room.removePlayer(other.id);
    for (let i = 0; i < 6 * TICK_HZ; i++) room.step();
    const parked = room.sim.spawns.get(carId)!;
    const car = room.sim.vehicles.get(carId)!;
    expect(Math.hypot(car.x - parked.x, car.z - parked.z)).toBeLessThan(0.5);
    room.dispose();
  });
});
