import { beforeAll, describe, expect, it } from 'vitest';
import { ALL_SUPPLIES, CITY, initPhysics, MAX_HEALTH, reserveFull, SUPPLY_SITES, Weapon, WEAPONS } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

function setup() {
  const room = new Room(CITY, { peds: 0, mode: 'zombies' });
  const a = room.addPlayer().id;
  const b = room.addPlayer().id;
  room.step();
  const put = (id: number, site: number, y = 0) => {
    const { x, z } = SUPPLY_SITES[site]!;
    room.sim.setPlayer(id, { ...room.state(id)!, x, y, z, vx: 0, vz: 0, vehicle: 0 });
  };
  return { room, a, b, put, z: room.zombies };
}

describe('Building supply runs', () => {
  it('claims a case once even with two scouts, shares capped reserves and quietly syncs late arrivals', () => {
    const { room, a, b, put, z } = setup();
    const first = room.combat.arms.get(a)!;
    const second = room.combat.arms.get(b)!;
    first.reserve![Weapon.Sidearm] = 0;
    first.weapon = Weapon.Bat;
    second.reserve![Weapon.Sidearm] = reserveFull(Weapon.Sidearm) - 1;
    put(a, 0);
    put(b, 0);
    room.step();
    expect(first.reserve![Weapon.Sidearm]).toBe(WEAPONS[Weapon.Sidearm]!.magazine);
    expect(second.reserve![Weapon.Sidearm]).toBe(reserveFull(Weapon.Sidearm));
    expect(z.stateFor(a)).toMatchObject({ points: 0, scrap: 135, squad: { searched: 1, purchases: 0 } });
    const sent: number[] = [];
    const flush = () => z.flush(room.players.keys(), (id) => { sent.push(id); });
    flush();
    expect(sent).toEqual([a, b]);
    sent.length = 0;
    room.step();
    flush();
    expect(sent).toEqual([]);
    expect(z.squad.scrap).toBe(135);
    const late = room.addPlayer().id;
    room.step();
    expect(z.stateFor(late).squad.searched).toBe(1);
  });

  it('needs a living scout on foot indoors, heals across the map, caps health and never revives', () => {
    const { room, a, b, put, z } = setup();
    put(a, 1, 4);
    z.step(room.tick);
    expect(z.squad.scrap).toBe(120);
    put(a, 1);
    const scout = room.sim.players.get(a)!;
    scout.vehicle = 1;
    z.step(room.tick);
    scout.vehicle = 0;
    scout.down = true;
    z.step(room.tick);
    expect(z.squad.scrap).toBe(120);
    scout.down = false;
    room.combat.hurt(a, 10, room.tick);
    room.combat.hurt(b, 55, room.tick);
    room.step();
    expect(room.state(a)!.health).toBe(MAX_HEALTH);
    expect(room.state(b)!.health).toBe(MAX_HEALTH - 25);
    room.combat.hurt(b, 999, room.tick);
    put(a, 3);
    room.step();
    expect(room.state(b)!.health).toBe(0);
    expect(z.squad.scrap).toBe(150);
  });

  it('carries partial circuits, restocks only on the next wave after a full clear, and resets on a fresh run', () => {
    const { room, a, put, z } = setup();
    const wave = () => {
      z.waves.phase = 'breather';
      z.waves.nextAt = room.tick;
      room.step();
    };
    put(a, 0);
    room.step();
    wave();
    expect(z.stateFor(a).squad.searched).toBe(1);
    for (let i = 1; i < SUPPLY_SITES.length; i++) {
      put(a, i);
      if (i === SUPPLY_SITES.length - 1) wave();
      else room.step();
      expect(z.squad.shotBonus).toBe((i + 1) * 5);
    }
    expect(z.stateFor(a).squad).toMatchObject({ searched: ALL_SUPPLIES, fullPower: true });
    const balance = z.squad.scrap;
    room.step();
    expect(z.squad.scrap).toBe(balance);
    wave();
    expect(z.squad.scrap).toBe(balance + 15);
    expect(z.stateFor(a).squad.searched).toBe(1 << (SUPPLY_SITES.length - 1));
    expect(z.squad.shotBonus).toBe(30);
    z.squad.start();
    expect(z.stateFor(a).squad).toMatchObject({ searched: 0, fullPower: false });
    expect(z.squad.shotBonus).toBe(0);
  });

  it('improves another squad member’s shots against infected, leaving other damage alone', () => {
    const { room, a, b, put, z } = setup();
    put(a, 0);
    z.waves.nextAt = room.tick;
    // The first spawn attempt can miss the street nodes near these two players.
    for (let i = 0; i < 100 && !z.zombies.size; i++) room.step();
    const target = [...z.zombies.values()][0]!;
    const health = target.health;
    z.damage(target.id, 10, room.tick, b, 'body');
    expect(target.health).toBeCloseTo(health - 10.5);
    z.damage(target.id, 10, room.tick, b, 'other');
    z.damage(target.id, 10, room.tick, 0, 'body');
    expect(target.health).toBeCloseTo(health - 30.5);
  });
});
