import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CARE_TIMEOUT, CITY, createVehicle, decode, DROP_EXPIRY, DROP_FLIGHT, DROP_NOISE, DROP_OPEN, DROP_RETRY,
  DROP_SCRAP, DROP_SITES, dropSite, encode, initPhysics, PLAZA_MEDIC, SOCKETS, SUPPLY_SITES, ZOMBIE_SHOP,
  ZombieNotice, zombiesInWave, ZombieWaves, ZOMBIE_SPAWN_NEAR, ZOMBIE_SPAWN_FAR, type CareOrder,
} from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

describe('Harbor Key supply flights', () => {
  let room: Room, first: number, second: number;
  const game = () => room.zombies;
  const state = (id = first) => game().stateFor(id);
  const drop = () => state().drop!;
  const site = () => dropSite(drop().site)!;
  const put = (id: number, x: number, z: number) => room.sim.setPlayer(id, { ...room.state(id)!, x, y: 0, z, vx: 0, vz: 0 });
  const step = (n = 1) => { while (n-- > 0) room.step(); };
  const jump = (tick: number) => { room.tick = tick - 1; step(); };
  function launch(wave = 3) {
    Object.assign(game().waves, { phase: 'breather', wave: wave - 1, nextAt: room.tick });
    step();
    game().waves.nextAt += 50000;
    game().allies.clear();
    for (const z of game().zombies.values()) Object.assign(z, { downUntil: room.tick + 50000, x: 29, z: -248 });
  }
  function landed() {
    launch();
    jump(drop().landsAt);
    expect(drop().landed).toBe(true);
    put(first, site().x + 1.25, site().z);
    put(second, site().x, site().z + 1.25);
    step();
  }
  function quote(): CareOrder {
    const { runId, purchases } = state().squad;
    return { care: 'open', target: drop().site, generation: drop().landsAt, runId, purchases, renew: false };
  }
  const request = (id: number, q: CareOrder) => game().care.request(id, q, room.tick);
  function hold(q: CareOrder, ticks: number, actors = [first]) {
    for (let i = 0; i < ticks; i++) {
      if (!(i % 15)) for (const id of actors) request(id, { ...q, renew: true });
      step();
    }
  }

  beforeEach(() => {
    room = new Room(CITY, { mode: 'zombies', traffic: 0, peds: 0 });
    first = room.addPlayer().id;
    second = room.addPlayer().id;
    put(first, 30, -216); put(second, 31, -216);
    step();
  });
  afterEach(() => room.dispose());

  it('keeps every authored site off roads, storefronts, supports and emergency access', () => {
    for (const s of DROP_SITES) {
      expect(dropSite(s.id)).toBe(s);
      expect(room.sim.physics.airBlocked(-1, { x: 1.1, y: 12, z: 1.1 }, s.x, 12.12, s.z,
        { x: 0, y: 0, z: 0, w: 1 }), 'obstruction at site ' + s.id).toBe(false);
      for (const p of [PLAZA_MEDIC, ...ZOMBIE_SHOP, ...SOCKETS, ...SUPPLY_SITES]) {
        expect(Math.hypot(p.x - s.x, p.z - s.z)).toBeGreaterThan(3);
      }
      for (const r of CITY.roads) {
        const [along, across] = r.axis === 'ns' ? [s.z, s.x] : [s.x, s.z];
        if (along >= r.from && along <= r.to) expect(Math.abs(across - r.at)).toBeGreaterThan(r.width / 2 + 1);
      }
    }
  });

  it.each([3, 6, 9])('delivers on wave %i, including the blackout, with a resumable absolute timer', wave => {
    launch(wave);
    expect(drop()).toMatchObject({ site: 1, landsAt: room.tick + DROP_FLIGHT, landed: false, rerouted: false });
    if (wave === 6) expect(state().city?.stage).toBe('grid-failure');
    const before = state().revision;
    expect(game().drops.beacon(room.tick)).toBeUndefined();
    const q = quote();
    jump(drop().landsAt - 1);
    expect(drop().landed).toBe(false);
    step();
    expect(drop().landed).toBe(true);
    expect(state().revision).toBeGreaterThan(before);
    expect(decode(encode(state(second)))).toEqual(state(second));
    expect(game().drops.target(q.target, q.generation)).toEqual(site());
    expect(game().drops.beacon(room.tick, { ...site(), x: site().x + 80 })).toBe(site());
    expect(game().drops.beacon(room.tick, { ...site(), x: site().x + 80.01 })).toBeUndefined();
    jump(q.generation + DROP_NOISE);
    expect(game().drops.beacon(room.tick)).toBeUndefined();
    jump(q.generation + DROP_EXPIRY - 1);
    expect(drop().opened).toBe(false);
    step();
    expect(state().drop).toBeUndefined();
  });

  it('skips an ordinary wave and a remote squad without changing the scheduled wave', () => {
    launch(2);
    expect(state().drop).toBeUndefined();
    game().zombies.clear();
    put(first, 0, -90); put(second, 2, -90);
    launch();
    expect(state().drop).toBeUndefined();
    expect(state().left).toBe(zombiesInWave(3, 2));
  });

  it('diverts once around a parked vehicle, rejects the old generation and waves off if occupied again', () => {
    launch();
    const original = quote();
    room.sim.setVehicle(createVehicle(1567, site().x, site().z, 0));
    jump(original.generation);
    expect(drop().site).not.toBe(original.target);
    expect(drop()).toMatchObject({ landsAt: room.tick + DROP_RETRY, rerouted: true, landed: false });
    request(first, original); step();
    expect(state().notice).toBe(ZombieNotice.DropGone);
    put(first, site().x, site().z);
    jump(drop().landsAt);
    expect(state().drop).toBeUndefined();
    expect(state(second).notice).toBe(ZombieNotice.WaveOff);
    expect(state().left).toBe(zombiesInWave(3, 2));
  });

  it('lands at the alternate and drops an unopened event at the wave boundary', () => {
    launch();
    put(first, site().x, site().z);
    jump(drop().landsAt);
    expect(drop().rerouted).toBe(true);
    jump(drop().landsAt);
    expect(drop().landed).toBe(true);
    put(second, site().x + 1.25, site().z);
    request(second, quote()); step();
    expect(state().care?.holds).toHaveLength(1);
    game().zombies.clear(); game().waves.toSpawn = 0;
    step();
    expect(state().phase).toBe('breather');
    expect(state().drop).toBeUndefined();
    expect(game().care.busy(second)).toBe(false);
  });

  it('accepts one completion by player ID, refills and treats standing players once without searching or using medicine', () => {
    landed();
    const patient = room.addPlayer().id;
    put(patient, 30, -216); step();
    for (const id of [patient, first, second]) game().care.bite(id, room.tick);
    room.combat.hurt(patient, 999, room.tick, 0, 'other');
    step();
    expect(game().care.patients.has(patient)).toBe(true);
    const refill = vi.spyOn(room.combat, 'scavenge');
    const before = state(), q = quote();
    request(second, q); request(first, q); step();
    expect(state().care?.holds).toHaveLength(2);
    hold(q, DROP_OPEN - 1, [second, first]);
    expect(state().scrap).toBe(before.scrap);
    expect(state().care?.holds).toHaveLength(2);
    step();
    expect(state().notice).toBe(ZombieNotice.DropOpened);
    expect(state(second).notice).toBe(ZombieNotice.DropGone);
    expect(refill.mock.calls).toEqual([[first, 'case'], [second, 'case']]);
    expect(state().scrap).toBe(before.scrap + DROP_SCRAP);
    expect(state().squad).toEqual(before.squad);
    for (const id of [first, second]) expect(state(id).care).toMatchObject({ infection: 0, used: false, holds: [], terminalAt: 0 });
    expect(state(patient).care!.infection).toBeGreaterThan(0);
    expect(drop().opened).toBe(true);
    request(first, q); step();
    expect(state().scrap).toBe(before.scrap + DROP_SCRAP);
    jump(q.generation + DROP_NOISE - 1);
    expect(game().drops.beacon(room.tick)).toBe(site());
    step();
    expect(state().drop).toBeUndefined();
  });

  it('rejects stale, interrupted, expired or unsupported holds and never pays at expiry', () => {
    landed();
    const q = quote(), before = state().scrap;
    request(first, { ...q, purchases: q.purchases + 1 }); step();
    expect(state().notice).toBe(ZombieNotice.StaleOrder);
    request(first, q); step();
    put(first, site().x + 2, site().z); step();
    expect(game().care.busy(first)).toBe(false);
    put(first, site().x + 1.25, site().z);
    request(first, q); step(CARE_TIMEOUT + 2);
    expect(game().care.busy(first)).toBe(false);
    jump(q.generation + DROP_EXPIRY - DROP_OPEN - 1);
    request(first, q); step();
    expect(game().care.busy(first)).toBe(true);
    hold(q, DROP_OPEN);
    expect(state().drop).toBeUndefined();
    expect(game().care.busy(first)).toBe(false);
    expect(state().scrap).toBe(before);
  });

  it('ends flight on a wipe and never pays a final-tick casualty', () => {
    landed();
    const q = quote(), before = state().scrap;
    request(first, q); step();
    hold(q, DROP_OPEN - 1);
    for (const id of [first, second]) room.combat.hurt(id, 999, room.tick, 0, 'other');
    step();
    expect(state().phase).toBe('over');
    expect(state().drop).toBeUndefined();
    expect(state().scrap).toBe(before);
  });

  it('draws idle walkers ahead of generators but respects close pursuit, combat lures and the last three', () => {
    launch();
    jump(drop().landsAt);
    const z = [...game().zombies.values()][0]!;
    const fort = vi.spyOn(game().fort, 'lure').mockReturnValue(SOCKETS[5]);
    const beacon = vi.spyOn(game().drops, 'beacon');
    const move = () => {
      beacon.mockClear();
      Object.assign(z, { strain: 'ordinary', x: 30, y: 0, z: -194, downUntil: 0 });
      step();
      return beacon.mock.calls.some(([, at]) => at === z);
    };
    expect(move()).toBe(true);
    expect(z.z).toBeGreaterThan(-194);
    expect(fort).not.toHaveBeenCalled();
    put(first, 30, -195);
    expect(move()).toBe(false);
    expect(z.biteAt).toBeGreaterThan(room.tick);
    put(first, 30, -216);
    z.biteAt = 0;
    game().hear(first, 30, -216, room.tick);
    expect(move()).toBe(false);
    z.lure = z.lureUntil = 0;
    game().waves.toSpawn = 0;
    for (const other of [...game().zombies.values()].slice(3)) game().damage(other.id, other.health, room.tick);
    step();
    expect(state().left).toBe(3);
    expect(move()).toBe(false);
    expect(fort).not.toHaveBeenCalled();
  });

  it('draws the surge from the same queue only, retaining spawn distances and both cap profiles', () => {
    launch();
    const waves = game().waves;
    const batch = game().zombies.size;
    const before = waves.toSpawn;
    waves.nextAt = drop().landsAt;
    jump(drop().landsAt);
    expect(waves.toSpawn).toBe(before - 2 * batch);
    expect(state().left).toBe(waves.quota);
    for (const z of [...game().zombies.values()].slice(batch)) {
      const nearest = Math.min(...[30, 31].map(x => Math.hypot(z.x - x, z.z + 216)));
      expect(nearest).toBeGreaterThanOrEqual(ZOMBIE_SPAWN_NEAR - 0.5);
      expect(nearest).toBeLessThanOrEqual(ZOMBIE_SPAWN_FAR + 0.5);
    }
    for (const large of [false, true]) {
      const totals = [false, true].map(surge => {
        const w = new ZombieWaves(large);
        Object.assign(w, { phase: 'breather', wave: 5, nextAt: 0 });
        let total = w.beginTick(0, 0, 4, 4);
        expect(w.beginTick(w.nextAt, w.releaseLimit, 4, 4, surge)).toBe(0);
        total += w.beginTick(w.nextAt, w.releaseLimit - 1, 4, 4, surge);
        expect(total).toBe(w.quota - w.toSpawn);
        while (w.toSpawn > 0) total += w.beginTick(w.nextAt, 0, 4, 4, surge);
        return total;
      });
      expect(totals).toEqual([zombiesInWave(6, 4), zombiesInWave(6, 4)]);
    }
  });
});
