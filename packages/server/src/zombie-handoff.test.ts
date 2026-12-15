import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  CITY, CRATE_ROLL_TICKS, DROPPED_PICKUP_TICKS, PRIMARY_WEAPONS, SELECT_TOSS_BASE, TICK_HZ, Weapon, ZOMBIE_SHOP,
  crateRoll, createRng, idleInput, initPhysics, primaryCount, weaponBit,
} from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

describe('Survival primary handoffs', () => {
  let room: Room, owner: number, ally: number;
  const arms = (id: number) => room.combat.arms.get(id)!;
  const put = (id: number, x: number, z: number) => room.sim.setPlayer(id, { ...room.state(id)!, x, y: 0, z, vx: 0, vz: 0, yaw: 0 });
  const toss = (weapon: number) => room.combat.input(owner, { ...idleInput(1), select: SELECT_TOSS_BASE + weapon }, room.tick);
  const give = (id: number, w: number) => room.combat.give(id, w, room.tick);
  const collect = (delay: number) => room.pickups.step(room.tick + delay);

  beforeEach(() => {
    room = new Room(CITY, { mode: 'zombies', peds: 0, traffic: 0, zombieStartPoints: 5000 });
    owner = room.addPlayer().id;
    ally = room.addPlayer().id;
    room.step();
    put(owner, 30, -216);
    put(ally, 30, -223);
    expect(give(owner, Weapon.Carbine)).toBe(true);
    room.combat.draw(owner, Weapon.Carbine, room.tick);
  });
  afterEach(() => room.dispose());

  it('sends a single copy with exact ammo, cancels the reload and draws the remaining primary', () => {
    expect(give(owner, Weapon.Shotgun)).toBe(true);
    const a = arms(owner);
    a.ammo[Weapon.Carbine] = 0;
    a.reserve![Weapon.Carbine] = 7;
    a.reloadUntil = room.tick + 3;
    a.reloadSlot = Weapon.Carbine;
    toss(Weapon.Carbine);
    toss(Weapon.Carbine); // A stale command must never throw the other gun.
    expect(a.weapon).toBe(Weapon.Shotgun);
    expect(a.owned & weaponBit(Weapon.Carbine)).toBe(0);
    expect(a.reserve![Weapon.Carbine]).toBe(0);
    expect(a.reloadUntil).toBe(0);
    expect(a.previousWeapon).toBeUndefined();
    expect(room.pickups.list()).toHaveLength(1);
    put(ally, 30, -219);
    collect(3);
    expect(room.pickups.list()[0]!.y).toBeGreaterThan(0.5);
    expect(arms(ally).owned & weaponBit(Weapon.Carbine)).toBe(0);
    collect(TICK_HZ);
    expect(room.pickups.list()).toHaveLength(0);
    expect(arms(ally).weapon).toBe(Weapon.Sidearm);
    expect(arms(ally).owned & weaponBit(Weapon.Carbine)).toBeTruthy();
    expect(arms(ally).ammo[Weapon.Carbine]).toBe(0);
    expect(arms(ally).reserve![Weapon.Carbine]).toBe(7);
  });

  it('blocks third purchases without charge, keeps refills and heavy weapons, and limits crate choices', () => {
    expect(give(owner, Weapon.Shotgun)).toBe(true);
    const shop = (w: number) => {
      const spot = ZOMBIE_SHOP.findIndex((s) => s.weapon === w);
      const { x, z } = ZOMBIE_SHOP[spot]!;
      put(owner, x, z);
      return room.zombies.buy(owner, spot, room.tick);
    };
    const points = room.zombies.points(owner);
    expect(shop(Weapon.Smg)).toBe(false);
    expect(room.zombies.points(owner)).toBe(points);
    arms(owner).ammo[Weapon.Carbine] = 1;
    expect(shop(Weapon.Carbine)).toBe(true);
    expect(shop(Weapon.Flamethrower)).toBe(true);
    expect(primaryCount(arms(owner).owned)).toBe(2);
    expect(crateRoll(createRng(1), arms(owner).owned)).toBe(Weapon.Launcher);
    expect(give(owner, Weapon.Launcher)).toBe(true);
    expect(crateRoll(createRng(1), arms(owner).owned)).toBe(-1);
  });

  it('reserves a paid crate slot during the roll', () => {
    expect(give(owner, Weapon.Launcher)).toBe(true);
    expect(give(owner, Weapon.Flamethrower)).toBe(true);
    const spot = ZOMBIE_SHOP.findIndex((s) => s.kind === 'crate');
    const { x, z } = ZOMBIE_SHOP[spot]!;
    put(owner, x, z);
    expect(room.zombies.buy(owner, spot, room.tick)).toBe(true);
    const reserved = room.zombies.stateFor(owner).roll.weapon;
    expect(PRIMARY_WEAPONS).toContain(reserved);
    for (const w of PRIMARY_WEAPONS) expect(give(owner, w)).toBe(false);
    for (let i = 0; i <= CRATE_ROLL_TICKS; i++) room.step();
    expect(arms(owner).owned & weaponBit(reserved)).toBeTruthy();
    expect(primaryCount(arms(owner).owned)).toBe(2);
  });

  it('leaves a pickup for a teammate with space and lets the sender reclaim it after three seconds', () => {
    give(ally, Weapon.Rifle);
    give(ally, Weapon.Smg);
    toss(Weapon.Carbine);
    expect(arms(owner).weapon).toBe(Weapon.Sidearm);
    put(ally, 30, -219);
    put(owner, 30, -219);
    collect(TICK_HZ);
    expect(room.pickups.list()).toHaveLength(1);
    expect(primaryCount(arms(ally).owned)).toBe(2);
    expect(primaryCount(arms(owner).owned)).toBe(0);
    collect(3 * TICK_HZ);
    expect(primaryCount(arms(owner).owned)).toBe(1);
    expect(room.pickups.list()).toHaveLength(0);
  });

  it('lands before a barricade and never hands the item through it', () => {
    room.zombies.barricades.panels.push({ id: 1, x: 30, y: 0, z: -218, yaw: 0, hp: 100 });
    toss(Weapon.Carbine);
    put(ally, 30, -218.3);
    collect(TICK_HZ);
    expect(room.pickups.list()[0]!.z).toBeGreaterThan(-218);
    room.resetWorld();
    expect(room.pickups.list()).toHaveLength(0);
  });

  it('rejects downed players and non-primaries, and expires unclaimed tosses', () => {
    room.sim.players.get(owner)!.down = true;
    toss(Weapon.Carbine);
    expect(arms(owner).weapon).toBe(Weapon.Carbine);
    room.sim.players.get(owner)!.down = false;
    room.combat.draw(owner, Weapon.Sidearm, room.tick);
    toss(Weapon.Sidearm);
    expect(room.pickups.list()).toHaveLength(0);
    room.combat.draw(owner, Weapon.Carbine, room.tick);
    toss(Weapon.Carbine);
    collect(DROPPED_PICKUP_TICKS);
    expect(room.pickups.list()).toHaveLength(0);
  });

  it('leaves Free Roam capacity and controls alone', () => {
    const free = new Room(CITY, { armory: 'testing', peds: 0, traffic: 0 });
    try {
      const { id } = free.addPlayer();
      expect(free.combat.give(id, Weapon.Lmg, 0)).toBe(true);
      const before = free.combat.kit(id)!;
      expect(primaryCount(before.owned)).toBeGreaterThan(2);
      free.combat.input(id, { ...idleInput(1), select: SELECT_TOSS_BASE + before.weapon }, 1);
      expect(free.combat.kit(id)).toEqual(before);
    } finally {
      free.dispose();
    }
  });
});
