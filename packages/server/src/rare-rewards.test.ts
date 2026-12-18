import { beforeAll, describe, expect, it, onTestFinished, vi } from 'vitest';
import {
  CITY, CRATE_ROLL_TICKS, DROP_OPEN, DROP_SITES, DeathCause, RARE_WEAPONS, SELECT_TOSS_BASE,
  TICK_HZ, Weapon, WEAPONS, ZOMBIE_SHOP, idleInput, initPhysics, reserveFull, reserveStart, weaponBit,
} from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

// The first loot roll is 0.027 with seed 130 and 0.259 with seed 1.
function setup(seed = 130) {
  const room = new Room(CITY, { seed, mode: 'zombies', peds: 0, traffic: 0, zombieStartPoints: 5000 });
  onTestFinished(() => room.dispose());
  const owner = room.addPlayer().id, ally = room.addPlayer().id;
  const put = (id: number, x: number, z: number) => room.sim.setPlayer(id, {
    ...room.state(id)!, x, y: 0, z, vx: 0, vz: 0, yaw: 0,
  });
  room.step();
  put(owner, 30, -216);
  put(ally, 30, -223);
  const arms = (id: number) => room.combat.arms.get(id)!;
  const toss = (weapon: number) => room.combat.input(owner, { ...idleInput(1), select: SELECT_TOSS_BASE + weapon }, room.tick);
  return { room, owner, ally, arms, put, toss };
}

describe('Zombie Survival rare weapon rewards', () => {
  it.each([130, 1])('previews the paid roll and settles the same gun in its reserved slot (seed %i)', seed => {
    const { room, owner, put, arms } = setup(seed);
    const crate = ZOMBIE_SHOP.findIndex(s => s.kind === 'crate');
    const { x, z } = ZOMBIE_SHOP[crate]!;
    put(owner, x, z);
    // Force a primary, leaving the specific gun up to the normal weighted roll.
    for (const w of [Weapon.Launcher, Weapon.Flamethrower]) expect(room.combat.give(owner, w, room.tick)).toBe(true);
    expect(room.zombies.buy(owner, crate, room.tick)).toBe(true);
    const perk = seed === 130 ? { rare: true } : {};
    const roll = room.zombies.stateFor(owner).roll;
    const weapon = roll.weapon;
    expect(RARE_WEAPONS).toContain(weapon);
    expect(roll).toEqual({ weapon, at: room.tick + CRATE_ROLL_TICKS, ...perk });
    expect(room.combat.give(owner, weapon, room.tick)).toBe(false);
    for (let i = 0; i < CRATE_ROLL_TICKS; i++) room.step();
    expect(arms(owner).weapon).toBe(weapon);
    expect(arms(owner).ammo[weapon]).toBe(WEAPONS[weapon]!.magazine);
    expect(room.zombies.stateFor(owner).reserve).toContainEqual({ weapon, rounds: reserveFull(weapon), ...perk });
  });

  it('rolls once per special defeat, allows a preview, and never rewards ordinary or repeated kills', () => {
    const { room, owner, arms } = setup();
    const game = room.zombies;
    Object.assign(game.waves, { phase: 'breather', wave: 1, nextAt: room.tick });
    room.step();
    const living = [...game.zombies.values()];
    const ordinary = living.find(z => z.strain === 'ordinary')!;
    const special = living.find(z => z.strain !== 'ordinary')!;
    Object.assign(special, { x: 30, y: 0, z: -216 });
    expect(game.damage(ordinary.id, 9999, room.tick, owner)).toBe(true);
    expect(room.pickups.list()).toHaveLength(0);
    expect(game.damage(special.id, 9999, room.tick, owner)).toBe(true);
    expect(game.damage(special.id, 9999, room.tick, owner)).toBe(false);
    room.pickups.step(room.tick + TICK_HZ - 1);
    expect(room.pickups.list()).toHaveLength(1);
    const { weapon, rare } = room.pickups.list()[0]!;
    expect(rare).toBe(true);
    expect(RARE_WEAPONS).toContain(weapon);
    room.pickups.step(room.tick + TICK_HZ);
    expect(room.pickups.list()).toHaveLength(0);
    expect(arms(owner).ammo[weapon]).toBe(WEAPONS[weapon]!.magazine);
    expect(game.stateFor(owner).reserve).toContainEqual({ weapon, rounds: reserveStart(weapon), rare: true });
  });

  it('pays a single event weapon at the opened supply site even if two players finish together', () => {
    const { room, owner, ally, put } = setup();
    const game = room.zombies, site = DROP_SITES[0];
    game.waves.phase = 'wave';
    game.drops.state = { site: site.id, landsAt: room.tick, landed: true, opened: false, rerouted: false };
    put(owner, site.x + 1.25, site.z);
    put(ally, site.x, site.z + 1.25);
    const { runId, purchases } = game.stateFor(owner).squad;
    for (let i = 0; i <= DROP_OPEN; i++) {
      if (!(i % 15)) for (const id of [owner, ally]) game.care.request(id, {
        care: 'open', target: site.id, generation: room.tick, runId, purchases, renew: i > 0,
      }, room.tick + i);
      if (i === DROP_OPEN) expect(room.pickups.list()).toHaveLength(0);
      game.care.advance(room.tick + i);
    }
    expect(room.pickups.list()).toMatchObject([{ x: site.x, z: site.z, rare: true }]);
  });

  it('keeps the perk and exact remaining rounds through flight, walls, incapacitation and a handoff', () => {
    const { room, owner, ally, put, toss, arms } = setup();
    const weapon = Weapon.Smg, bit = weaponBit(weapon);
    expect(room.combat.give(owner, weapon, room.tick, { ammo: 0, reserve: 7 }, true)).toBe(true);
    room.combat.draw(owner, weapon, room.tick);
    const send = vi.fn();
    room.zombies.flush([owner], send);
    toss(weapon);
    expect((arms(owner).rare ?? 0) & bit).toBe(0);
    expect(room.pickups.list()).toMatchObject([{ weapon, rare: true }]);
    // Replace the tossed weapon with an ordinary gun and identical rounds. Only the perk changed.
    expect(room.combat.give(owner, weapon, room.tick, { ammo: 0, reserve: 7 })).toBe(true);
    room.zombies.flush([owner], send);
    room.zombies.flush([owner], send);
    expect(send).toHaveBeenCalledTimes(2);
    expect(room.zombies.stateFor(owner).reserve).toContainEqual({ weapon, rounds: 7 });
    put(ally, 30, -219.5);
    room.zombies.barricades.panels.push({ id: 1, x: 30, y: 0, z: -219.25, yaw: 0, hp: 100 });
    room.pickups.step(room.tick + TICK_HZ);
    expect(room.pickups.list()).toHaveLength(1);
    room.zombies.barricades.panels.length = 0;
    room.sim.players.get(ally)!.down = true;
    room.pickups.step(room.tick + TICK_HZ + 1);
    expect(room.pickups.list()).toHaveLength(1);
    room.sim.players.get(ally)!.down = false;
    room.pickups.step(room.tick + TICK_HZ + 2);
    expect(room.pickups.list()).toHaveLength(0);
    expect(arms(ally).ammo[weapon]).toBe(0);
    expect(room.zombies.stateFor(ally).reserve).toContainEqual({ weapon, rounds: 7, rare: true });
    room.combat.draw(ally, weapon, room.tick + TICK_HZ + 3);
    room.combat.finishSurvivalDeath(ally, room.tick + TICK_HZ + 4, 0, DeathCause.Zombie);
    expect(room.pickups.list()).toMatchObject([{ weapon, rare: true }]);
    room.resetWorld();
    expect(room.pickups.list()).toHaveLength(0);
    expect(arms(ally).rare ?? 0).toBe(0);
  });
});
