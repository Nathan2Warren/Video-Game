import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  CARE_TIMEOUT, CITY, DeathCause, MAX_HEALTH, RECALL_TICKS, TICK_HZ, decode, encode,
  idleInput, initPhysics, type CareOrder, type RecallSite,
} from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

describe('squad revive points', () => {
  let room: Room, helper: number, teammate: number;
  const game = () => room.zombies;
  const state = (id = helper) => game().stateFor(id);
  const sites = () => state().care?.recalls ?? [];
  const step = (n = 1) => { while (n-- > 0) room.step(); };
  const put = (id: number, p: { x: number; y: number; z: number }) => {
    room.sim.setPlayer(id, { ...room.state(id)!, x: p.x, y: p.y, z: p.z, vx: 0, vz: 0 });
  };
  function launch(wave = 3) {
    Object.assign(game().waves, { phase: 'breather', wave: wave - 1, nextAt: room.tick });
    step();
    game().waves.nextAt += 50000;
    game().allies.clear();
    for (const z of game().zombies.values()) z.downUntil = room.tick + 50000;
  }
  function eliminate(id = teammate) {
    room.combat.damage(id, 999, room.tick);
    step();
    expect(game().care.patients.has(id)).toBe(true);
    // Expire the normal rescue window without relying on its configured duration.
    room.tick = game().care.patients.get(id)!.bleedAt - 1;
    step();
    expect(game().awaitingNextRun(id)).toBe(true);
  }
  function order(site: RecallSite): CareOrder {
    return { care: 'recall', target: site.id, generation: state().wave, runId: state().squad.runId,
      purchases: state().squad.purchases, renew: false };
  }
  const request = (q: CareOrder, actor = helper) => game().care.request(actor, q, room.tick);
  function hold(q: CareOrder, n: number) {
    for (let i = 0; i < n; i++) {
      if (i % 15 === 0) request({ ...q, renew: true });
      step();
    }
  }

  beforeEach(() => {
    room = new Room(CITY, { mode: 'zombies', peds: 0, traffic: 0, zombieStartPoints: 200 });
    helper = room.addPlayer().id;
    teammate = room.addPlayer().id;
    put(helper, { x: 30, y: 0, z: -216 });
    put(teammate, { x: 31, y: 0, z: -216 });
    step();
  });
  afterEach(() => room.dispose());

  it.each([2, 3, 4, 6, 9])('offers two distant sites only on every third wave (wave %i)', wave => {
    launch(wave);
    expect(sites()).toHaveLength(wave % 3 ? 0 : 2);
    for (const site of sites()) {
      expect(site.player).toBe(0);
      for (const id of [helper, teammate]) {
        const p = room.state(id)!;
        expect(Math.hypot(site.x - p.x, site.z - p.z)).toBeGreaterThanOrEqual(30);
      }
    }
    expect(decode(encode(state()))).toEqual(state());
  });

  it('holds for ten seconds through infected damage, then spends one point and rejoins without a new purse', () => {
    launch();
    const site = sites()[0]!;
    put(helper, site);
    request(order(site)); step();
    expect(game().care.busy(helper)).toBe(false);
    eliminate();
    const before = state(teammate).points;
    const q = order(site);
    request(q);
    room.combat.damage(helper, 1, room.tick, 0, DeathCause.Zombie);
    step();
    expect(state().care?.holds[0]).toMatchObject({ action: 'recall', endsAt: room.tick + 10 * TICK_HZ });
    expect(sites().map(s => s.player)).toEqual([teammate, 0]);
    expect(decode(encode(state(teammate)))).toEqual(state(teammate));
    hold(q, RECALL_TICKS - 1);
    expect(state(teammate).joined).toBe(false);
    room.combat.damage(helper, 5, room.tick, 0, DeathCause.Zombie);
    step();
    expect(room.state(helper)!.health).toBeLessThan(MAX_HEALTH);
    expect(state(teammate)).toMatchObject({ joined: true, points: before });
    expect(game().awaitingNextRun(teammate)).toBe(false);
    const returned = room.state(teammate)!;
    expect(returned.health).toBe(MAX_HEALTH);
    expect(Math.hypot(returned.x - site.x, returned.z - site.z)).toBeLessThanOrEqual(6.01);
    expect(sites()).toHaveLength(1);
    eliminate();
    request(q); step();
    expect(game().care.busy(helper)).toBe(false);
    expect(sites()).toHaveLength(1);
    expect(sites()[0]!.player).toBe(teammate);
  });

  it('finishes even a last-tick start at the end of the break but rejects a late helper', () => {
    const other = room.addPlayer().id;
    launch(); eliminate();
    const [site, spare] = sites();
    put(helper, site!);
    put(other, spare!);
    const q = order(site!);
    game().zombies.clear();
    game().waves.toSpawn = 0;
    request(q); step();
    expect(state().phase).toBe('breather');
    expect(sites()).toEqual([site]);
    request(order(spare!), other);
    hold(q, RECALL_TICKS - 1);
    expect(game().care.busy(other)).toBe(false);
    expect(state(teammate).joined).toBe(false);
    step();
    expect(state(teammate)).toMatchObject({ joined: true, wave: 4 });
    expect(sites()).toEqual([]);
  });

  it('reserves distinct casualties for simultaneous holds and releases one if the helper goes down', () => {
    const other = room.addPlayer().id, fourth = room.addPlayer().id;
    launch();
    eliminate();
    eliminate(fourth);
    const [a, b] = sites();
    expect([a!.player, b!.player]).toEqual([teammate, fourth]);
    put(helper, a!);
    put(other, b!);
    request(order(a!)); request(order(b!), other);
    step();
    expect(state().care?.holds).toHaveLength(2);
    room.combat.damage(other, 999, room.tick, 0, DeathCause.Zombie);
    step();
    expect(state().care?.holds).toMatchObject([{ player: helper, target: a!.id }]);
    expect(game().care.patients.has(other)).toBe(true);
    expect(decode(encode(state()))).toEqual(state());
    hold(order(a!), RECALL_TICKS);
    expect(state(teammate).joined).toBe(true);
    expect(state(fourth).joined).toBe(false);
    expect(sites()).toMatchObject([{ id: b!.id, player: fourth }]);
  });

  it('requires proximity and continuous input, releases reservations and never restarts during a break', () => {
    launch(); eliminate();
    const site = sites()[0]!;
    const q = order(site);
    request(q); step();
    expect(game().care.busy(helper)).toBe(false);
    put(helper, site);
    request({ ...q, generation: 6 }); step();
    expect(game().care.busy(helper)).toBe(false);
    request(q); step();
    game().input(helper, { ...idleInput(1), moveX: 1 }, room.tick);
    expect(game().care.busy(helper)).toBe(false);
    request(q); step(CARE_TIMEOUT + 2);
    expect(game().care.busy(helper)).toBe(false);
    request(q); step();
    game().care.disconnect(teammate);
    game().connection(teammate, true);
    expect(game().care.busy(helper)).toBe(false);
    expect(sites().every(s => !s.player)).toBe(true);
    game().connection(teammate, false);
    request(q); step();
    game().zombies.clear();
    game().waves.toSpawn = 0;
    step();
    expect(sites()).toHaveLength(1);
    request({ ...q, care: 'release' });
    request(q); step();
    expect(sites()).toHaveLength(0);
    expect(game().care.busy(helper)).toBe(false);
  });
});
