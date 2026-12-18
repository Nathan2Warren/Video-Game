import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  CITY, createVehicle, MERCHANT_SITES, merchantOffers, merchantWavesLeft, reserveFull, TICK_HZ, Weapon,
  weaponBit, ZombieNotice, zombiesInWave, type MerchantOrder,
} from '@game/shared';
import { Room } from './room';

describe('traveling merchant', () => {
  let room: Room, a: number, b: number;
  const game = () => room.zombies;
  const state = (id = a) => game().stateFor(id);
  const site = () => MERCHANT_SITES[state().merchant!.site]!;
  const put = (id: number, x: number, z: number) => room.sim.setPlayer(id, { ...room.state(id)!, x, y: 0, z, vx: 0, vz: 0 });
  const approach = (id: number) => {
    const s = site();
    put(id, s.x + Math.sign(s.avenue - s.x) * 2, s.z);
  };
  const start = (wave: number) => {
    game().zombies.clear();
    Object.assign(game().waves, { phase: 'breather', wave: wave - 1, nextAt: room.tick });
    room.step();
    game().waves.nextAt += 10000;
    game().allies.clear();
  };
  const clear = () => {
    game().zombies.clear();
    game().waves.toSpawn = 0;
    room.step();
    expect(state().phase).toBe('breather');
  };
  function order(merchant: number, confirmed = false): MerchantOrder {
    const { runId, purchases } = state().squad;
    return { merchant, runId, purchases, visit: state().merchant!.visit, confirmed };
  }
  const buy = (id: number, q: MerchantOrder) => game().buyMerchant(id, q, room.tick);
  const solid = (s: typeof MERCHANT_SITES[number]) => !!room.sim.physics.raycast(s.x, 4, s.z, 0, -1, 0, 2);

  beforeEach(() => {
    room = new Room(CITY, { mode: 'zombies', peds: 0, traffic: 0, zombieStartPoints: 3200 });
    a = room.addPlayer().id;
    b = room.addPlayer().id;
    put(a, 30, -216);
    put(b, 31, -216);
    room.step();
  });
  afterEach(() => room.dispose());

  it('clears expired stock when the room advances straight from wave five to seven', () => {
    start(5);
    expect(state().merchant?.visit).toBe(5);
    start(7);
    expect(state().merchant).toBeUndefined();
    start(10);
    expect(state().merchant?.visit).toBe(10);
  });

  it('visits all six curbs, stays through the break and departs on the second clear even if ignored', () => {
    start(4);
    expect(state().merchant).toBeUndefined();
    for (let i = 0; i < MERCHANT_SITES.length; i++) {
      const visit = 5 * (i + 1);
      start(visit);
      const { merchant, left } = state();
      expect(merchant).toEqual({ site: i, visit, sold: 0 });
      expect(merchantWavesLeft(merchant!, visit)).toBe(2);
      expect(left).toBe(zombiesInWave(visit, 2));
      const parked = site();
      expect(solid(parked)).toBe(true);
      clear();
      expect(state().merchant).toEqual(merchant);
      start(visit + 1);
      expect(merchantWavesLeft(state().merchant!, state().wave)).toBe(1);
      expect(state().merchant).toEqual(merchant);
      clear();
      expect(state().merchant).toBeUndefined();
      expect(solid(parked)).toBe(false);
    }
  });

  it('skips a parked car and a survivor, retries a totally blocked dispatch and never repeats the last site', () => {
    const [first, second] = MERCHANT_SITES;
    room.sim.setVehicle(createVehicle(1567, first.x, first.z, 0));
    put(b, second.x, second.z);
    start(5);
    expect(state().merchant?.site).toBe(2);
    clear(); start(6); clear();
    for (const [i, s] of MERCHANT_SITES.entries()) if (i !== 2 && i > 0) room.sim.setVehicle(createVehicle(1600 + i, s.x, s.z, 0));
    start(10);
    expect(state().merchant).toBeUndefined();
    room.sim.removeVehicle(1603);
    room.tick += 5 * TICK_HZ;
    room.step();
    expect(state().merchant).toMatchObject({ site: 3, visit: 10 });
  });

  it('still finds a route beside a car on the plaza marker and blocks trading through a wall', () => {
    put(a, 33, -216); put(b, 34, -216);
    room.sim.setVehicle(createVehicle(1567, 30, -216, 0));
    start(5);
    expect(state().merchant).toBeDefined();
    approach(a);
    const s = site();
    room.sim.physics.addStatic({ x: s.x + Math.sign(s.avenue - s.x) * 1.5, y: 1, z: s.z, hx: 0.1, hy: 1, hz: 1 });
    expect(buy(a, order(1))).toBe(false);
    expect(state().notice).toBe(ZombieNotice.OutOfReach);
    expect(state().points).toBe(3200);
    expect(state().merchant!.sold).toBe(0);
  });

  it('gives the first buyer the exclusive weapon once, charges only personal points and syncs remaining stock', () => {
    start(5);
    const q = order(0), before = state();
    expect(buy(a, q)).toBe(false);
    expect(state().notice).toBe(ZombieNotice.OutOfReach);
    approach(a); approach(b);
    expect(buy(a, q)).toBe(true);
    expect(buy(b, q)).toBe(false);
    expect(state(b).notice).toBe(ZombieNotice.SoldOut);
    expect(buy(a, q)).toBe(false);
    expect(room.combat.kit(a)!.owned & weaponBit(Weapon.Sword)).toBeTruthy();
    expect(room.combat.kit(b)!.owned & weaponBit(Weapon.Sword)).toBeFalsy();
    expect(state().points).toBe(before.points - 850);
    expect(state(b).points).toBe(before.points);
    expect(state().scrap).toBe(before.scrap);
    expect(state().squad.purchases).toBe(before.squad.purchases);
    expect(state(room.addPlayer().id).merchant?.sold).toBe(1);
    clear();
    expect(state().merchant?.sold).toBe(1);
  });

  it('requires a current confirmed squad quote and applies the discount once for both players', () => {
    start(5);
    approach(a); approach(b);
    expect(buy(a, order(3))).toBe(false);
    expect(state().notice).toBe(ZombieNotice.ConfirmScrap);
    const stale = order(3, true);
    game().squad.spend(10);
    expect(buy(a, stale)).toBe(false);
    expect(state().notice).toBe(ZombieNotice.StaleOrder);
    game().squad.scrap = 39;
    expect(buy(a, order(3, true))).toBe(false);
    expect(state().notice).toBe(ZombieNotice.ScrapPoor);
    expect(state().merchant!.sold).toBe(0);
    game().squad.scrap = 40;
    const valid = order(3, true);
    expect(buy(b, valid)).toBe(true);
    expect(buy(a, valid)).toBe(false);
    expect(state().scrap).toBe(0);
    expect(state().squad.guard).toBe(1);
    expect(state().squad.purchases).toBe(valid.purchases + 1);
    expect(state().points).toBe(3200);
    expect(state(b).points).toBe(3200);
  });

  it('offers a discounted shield at max rank without bypassing its once-per-wave limit', () => {
    start(5);
    approach(a);
    game().squad.scrap = 1000;
    for (let i = 0; i < 3; i++) game().squad.buy('guard', 5, room.tick, false);
    const offers = () => merchantOffers(5, state().squad);
    expect(offers()[3]).toMatchObject({ supply: 'shelter', price: 45 });
    game().squad.buy('shelter', 5, room.tick, false);
    expect(buy(a, order(3, true))).toBe(false);
    expect(state().notice).toBe(ZombieNotice.ShieldUsed);
    expect(state().merchant!.sold).toBe(0);
    clear(); start(6);
    const balance = state().scrap;
    expect(buy(a, order(3, true))).toBe(true);
    expect(state().scrap).toBe(balance - 45);
    expect(state().squad.shelterUsed).toBe(true);
  });

  it('leaves inventory, points and stock intact when a gun or refill cannot be granted', () => {
    start(15);
    approach(a); approach(b);
    room.combat.give(a, Weapon.Smg, room.tick);
    room.combat.give(a, Weapon.Shotgun, room.tick);
    expect(buy(a, order(0))).toBe(false);
    expect(state().notice).toBe(ZombieNotice.NoSlot);
    room.combat.refill(a, Weapon.Sidearm);
    expect(buy(a, order(2))).toBe(false);
    expect(state().points).toBe(3200);
    expect(state().merchant!.sold).toBe(0);
    const arms = room.combat.arms.get(a)!;
    arms.reserve![Weapon.Smg] = 0;
    arms.reserve![Weapon.Sidearm] = 0;
    expect(buy(a, order(2))).toBe(true);
    expect(arms.reserve![Weapon.Smg]).toBe(reserveFull(Weapon.Smg));
    expect(arms.reserve![Weapon.Sidearm]).toBe(reserveFull(Weapon.Sidearm));
    expect(buy(a, order(1))).toBe(true);
    expect(state().armor).toBe(50);
    expect(state().points).toBe(2400);
    expect(buy(b, order(0))).toBe(true);
    expect(room.combat.kit(b)!.weapon).toBe(Weapon.Lmg);
  });

  it('invalidates a confirmation on departure, at the next visit, on wipe and after a run restart', () => {
    start(5);
    const q = order(3, true);
    clear(); start(6); clear();
    expect(buy(a, q)).toBe(false);
    expect(state().notice).toBe(ZombieNotice.MerchantGone);
    start(10);
    approach(a);
    expect(buy(a, q)).toBe(false);
    expect(merchantOffers(10, state().squad)[0]).toMatchObject({ weapon: Weapon.Launcher });
    const parked = site();
    for (const id of [a, b]) room.sim.setPlayer(id, { ...room.state(id)!, health: 0 });
    room.step();
    expect(state().phase).toBe('over');
    expect(state().merchant).toBeUndefined();
    expect(solid(parked)).toBe(false);
    room.tick = game().waves.nextAt;
    room.step(); room.step();
    start(5);
    approach(a);
    expect(state().squad.runId).not.toBe(q.runId);
    expect(buy(a, q)).toBe(false);
    expect(state().scrap).toBe(120);
    expect(state().merchant!.sold).toBe(0);
  });
});
