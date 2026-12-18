import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  BACKUP_PICKUP, CITY, CROSSING_VAN, decode, encode, initPhysics, LeafPhase, LIFT_BOOTH, MAX_PEDS_PER_SNAPSHOT,
  MECHANIC, PICKUP, TICK_HZ, zombiesInWave, type CrossingCommand,
} from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

describe('Last Crossing', () => {
  let room: Room;
  const start = (size = 1) => {
    room = new Room(CITY, { mode: 'crossing', traffic: 0, peds: 0 });
    const ids = Array.from({ length: size }, () => room.addPlayer().id);
    room.step();
    const game = room.zombies, w = game.waves, scenario = game.crossing!;
    const put = (id: number, at: { x: number; z: number }) =>
      room.sim.setPlayer(id, { ...room.state(id)!, ...at, y: 0, vx: 0, vz: 0, vehicle: 0 });
    const stage = (wave: number, left = 0) => {
      Object.assign(w, { phase: 'wave', wave, quota: 72, toSpawn: left, resolved: 72 - left, nextAt: room.tick + 1200 });
      room.step();
    };
    const act = (ids: number[], crossing: CrossingCommand, ticks = 60) => {
      const q = { crossing, runId: w.runId, wave: w.wave, purchases: game.squad.purchases };
      for (let i = 0; i < ticks; i++) {
        if (i % 10 === 0) for (const id of ids) scenario.request(id, { ...q, renew: !!i }, room.tick);
        room.step();
      }
    };
    return { ids, w, game, scenario, put, stage, act, state: () => scenario.state(ids[0]!) };
  };
  afterEach(() => room.dispose());

  it('sends live actors and the newest bodies when wave six opens before wave five despawns', () => {
    const { ids, game, w, put } = start(2);
    put(ids[0]!, { x: 0, z: -50 });
    put(ids[1]!, { x: 7, z: -156 });
    // Run three opens wave six with a horde. Accelerate only the release and breather timers.
    Object.assign(w, { phase: 'breather', wave: 4, runId: 3, nextAt: room.tick });
    room.step();
    for (const ally of game.allies.values()) ally.downUntil = room.tick + 120;
    for (let i = 0; i < 120 && w.phase === 'wave'; i++) {
      for (const z of game.zombies.values()) if (z.health > 0) game.damage(z.id, 9999, room.tick);
      w.nextAt = room.tick;
      room.step();
    }
    expect(w).toMatchObject({ phase: 'breather', resolved: zombiesInWave(5, 2) });
    w.nextAt = room.tick;
    room.step();

    const raw = room.snapshotPeds(), sent = room.networkPeds();
    expect(raw.length).toBeGreaterThan(MAX_PEDS_PER_SNAPSHOT);
    expect(sent).toHaveLength(MAX_PEDS_PER_SNAPSHOT);
    const visible = new Set(sent.map(p => p.id));
    expect(game.allies.size).toBeGreaterThan(0);
    expect(raw.every(p => p.health <= 0 || visible.has(p.id))).toBe(true);
    const infected = [...game.zombies.values()].filter(z => z.scheduled);
    const dead = infected.filter(z => z.health <= 0);
    expect(dead).toHaveLength(zombiesInWave(5, 2));
    const newestOmitted = Math.max(...dead.filter(z => !visible.has(z.id)).map(z => z.diedAt));
    expect(dead.filter(z => visible.has(z.id)).every(z => z.diedAt >= newestOmitted)).toBe(true);
    expect(w).toMatchObject({ phase: 'wave', wave: 6, quota: zombiesInWave(6, 2) });
    expect(w.toSpawn + infected.length - dead.length).toBe(w.quota);
  });

  it('opens one Pelican Fuel job, reserves an empty seat and keeps a foot route after a wreck', () => {
    const { ids, stage, state, put, act, game } = start();
    const id = ids[0]!;
    put(id, { ...MECHANIC, z: MECHANIC.z - 1 });
    stage(1);
    expect(state().action).toBe('help');
    act(ids, 'help');
    expect(state()).toMatchObject({ job: 'follow', van: true, action: 'board' });
    act(ids, 'board');
    expect(state().job).toBe('riding');
    const van = room.sim.vehicles.get(CROSSING_VAN)!;
    expect(room.sim.freeSeat(van, van.x, van.z)).toBe(0);
    const snapshot = game.stateFor(id);
    expect(decode(encode(snapshot))).toEqual(snapshot);
    van.wrecked = true;
    room.step();
    expect(state()).toMatchObject({ van: false, job: 'stay' });
    expect(room.sim.reservedSeat).toBeNull();
    act(ids, 'help');
    expect(state().van).toBe(false);
  });

  it('keeps the south passage down and the booth spend atomic, including simultaneous completions', () => {
    const { ids, w, put, stage, act, state, game } = start(2);
    put(ids[0]!, LIFT_BOOTH);
    put(ids[1]!, { ...LIFT_BOOTH, x: 8 });
    stage(4, 1);
    expect(state()).toMatchObject({ route: 'south', booth: true, roadblock: expect.any(Number) });
    expect(state().roadblock).toBeGreaterThan(0);
    const bridge = room.sim.bridgeStates[0]!;
    bridge.since = -6000;
    stage(5, 1);
    const initial = game.squad.scrap;
    act(ids, 'delay');
    expect(bridge.phase).toBe(LeafPhase.Closed);
    expect(state().delayed).toBe(true);
    expect(game.squad.scrap).toBe(initial - 100);
    expect(w.phase).toBe('wave');
    stage(5);
    expect(w.nextAt - room.tick).toBe(20 * TICK_HZ);
    expect(game.stateFor(ids[0]!).points).toBe(125);
    act(ids, 'delay');
    expect(w.nextAt - room.tick).toBe(18 * TICK_HZ);
    expect(game.squad.scrap).toBe(initial - 100 + 60);
  });

  it('holds split shores together through grace, revokes consent on departure, and starts the next wave on an exact tie', () => {
    const { ids: [a, b], stage, act, w, scenario, put, state } = start(2);
    put(a!, PICKUP);
    stage(5);
    act([a!], 'leave');
    expect(state().members.find(m => m.id === a)?.vote).toBe(true);
    put(a!, LIFT_BOOTH);
    room.step();
    expect(state().members.every(m => !m.vote)).toBe(true);
    put(a!, PICKUP);
    put(b!, { ...PICKUP, x: 2 });
    scenario.connection(b!, true);
    act([a!, b!], 'leave');
    expect(w.phase).toBe('breather');
    expect(state().members.find(m => m.id === b)).toMatchObject({ away: true, vote: false });
    scenario.connection(b!, false);
    w.nextAt = room.tick + 60;
    act([b!], 'leave');
    expect(state().route).toBe('gone');
    expect(w).toMatchObject({ phase: 'wave', wave: 6 });
    expect(w.toSpawn).toBeGreaterThan(0);
  });

  it.each([1, 2, 4])('evacuates %i confirmed survivors one tick before expiry without writing a survival record', size => {
    const { ids, stage, act, w, put, state } = start(size);
    ids.forEach((id, i) => put(id, { ...PICKUP, x: i * 1.6 - 2 }));
    stage(5);
    w.nextAt = room.tick + 61;
    act(ids, 'leave');
    expect(w.phase).toBe('over');
    expect(state().route).toBe('evacuated');
    expect(w.results).toEqual([]);
    expect(w.result).toBeNull();
    w.nextAt = room.tick;
    room.step();
    expect(state()).toMatchObject({ delayed: false, job: 'quiet', members: [], roadblock: 0 });
  });

  it('holds for a patient outside, accepts a patient inside, and does not require their vote', () => {
    const { ids: [a, b], w, stage, act, put, game, state } = start(2);
    put(a!, PICKUP);
    put(b!, LIFT_BOOTH);
    stage(5, 1);
    room.combat.hurt(b!, 999, room.tick);
    room.step();
    expect(game.care.pending(b!)).toBe(true);
    stage(5);
    act([a!], 'leave');
    expect(w.phase).toBe('breather');
    expect(state().members[1]).toMatchObject({ inside: false, patient: true, vote: false });
    put(b!, { ...PICKUP, x: 2 });
    room.step();
    expect(state().route).toBe('evacuated');
  });

  it('spends nothing if the booth hold ends on the last tick or the balance changes', () => {
    const { ids, stage, act, put, w, game, state } = start();
    put(ids[0]!, LIFT_BOOTH);
    stage(5);
    const initial = game.squad.scrap;
    act(ids, 'delay', 30);
    game.squad.spend(1);
    room.step();
    expect(state().delayed).toBe(false);
    w.nextAt = room.tick + 60;
    act(ids, 'delay');
    expect(w.wave).toBe(6);
    expect(game.squad.scrap).toBe(initial - 1);
  });

  it.each([true, false])('uses the scheduled Brute and rechecks the swept lane (blocked %s)', blocked => {
    const { ids: [a], w, game, put, state } = start();
    put(a!, { x: 0, z: -161 });
    Object.assign(w, { phase: 'breather', wave: 4, nextAt: room.tick });
    room.step();
    w.nextAt = room.tick + 600;
    const brute = [...game.zombies.values()].find(z => z.strain === 'brute')!;
    for (const z of game.zombies.values()) if (z !== brute) z.downUntil = room.tick + 600;
    expect(brute.scheduled).toBe(true);
    Object.assign(brute, { x: 0, y: 0, z: -158.6, nextBite: 0, downUntil: 0 });
    room.step();
    const at = room.tick + 2 * TICK_HZ;
    expect(state().impact).toBe(at);
    const car = room.sim.vehicles.get(state().roadblock)!;
    put(a!, blocked ? { x: -4, z: -156 } : { x: 6, z: -162 });
    while (room.tick < at) room.step();
    expect(car.x).toBeCloseTo(blocked ? 0 : -3.8, 1);
    expect(state().impact).toBe(0);
    expect(w.phase).toBe('wave');
  });

  it('redirects a committed tall boat passage to the plaza and offers no booth', () => {
    const { ids, stage, scenario, put, state, act } = start();
    stage(4, 1);
    expect(scenario.route.hold(room.sim.physics.bridges[0]!, true)).toBe(false);
    put(ids[0]!, BACKUP_PICKUP);
    stage(5);
    expect(state()).toMatchObject({ route: 'plaza', booth: false });
    act(ids, 'leave');
    expect(state().route).toBe('evacuated');
  });
});
