import { beforeAll, expect, it } from 'vitest';
import { BLEED_TICKS, CITY, createVehicle, initPhysics, LOADOUTS, MAX_HEALTH, reserveStart, Weapon, WEAPONS } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

it('recalls a fallen driver on foot with fresh starter ammunition and no duplicate rare weapon', () => {
  const room = new Room(CITY, { mode: 'zombies', peds: 0, traffic: 0 });
  try {
    const { id } = room.addPlayer();
    const helper = room.addPlayer();
    room.step();
    room.zombies.waves.nextAt = room.tick;
    room.step();
    const at = { x: 33, y: 1, z: -216 };
    expect(room.combat.respawnAt(helper.id, at, room.tick)).toBe(false);
    expect(room.combat.give(id, Weapon.Shotgun, room.tick, undefined, true)).toBe(true);
    room.combat.draw(id, Weapon.Shotgun, room.tick);
    const arms = room.combat.arms.get(id)!;
    arms.ammo[Weapon.Sidearm] = 0;
    arms.reserve![Weapon.Sidearm] = 0;
    arms.sights = true;
    const car = createVehicle(1555, 30, -216, 0);
    car.driver = id;
    room.sim.setVehicle(car);
    room.state(id)!.vehicle = car.id;
    room.combat.hurt(id, 999, room.tick);
    expect(room.zombies.care.pending(id)).toBe(true);
    expect(room.combat.respawnAt(id, at, room.tick)).toBe(false);
    // Settle at the bleed deadline before moving the driver out of the seat.
    room.tick += BLEED_TICKS;
    room.zombies.care.settle(room.tick);
    expect(room.zombies.awaitingNextRun(id)).toBe(true);
    expect(room.sim.vehicles.get(car.id)!.corpse).toBe(id);
    expect(room.combat.respawnAt(id, at, room.tick)).toBe(true);
    expect(room.sim.vehicles.get(car.id)!.corpse).toBeUndefined();
    expect(room.snapshotPlayers().find(p => p.id === id)).toMatchObject({
      ...at, vx: 0, vz: 0, health: MAX_HEALTH, vehicle: 0, down: false, reloading: false,
      weapon: Weapon.Sidearm, owned: LOADOUTS.zombies.owned, ammo: WEAPONS[Weapon.Sidearm]!.magazine,
    });
    expect(arms.reserve![Weapon.Sidearm]).toBe(reserveStart(Weapon.Sidearm));
    expect(arms.rare).toBeUndefined();
    expect(arms.sights).toBe(false);
    expect(room.tallyOf(id).deaths).toBe(1);
    expect(room.combat.respawnAt(id, at, room.tick)).toBe(false);
  } finally {
    room.dispose();
  }
});
