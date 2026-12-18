import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  BLEED_TICKS, Buttons, CARE_TIMEOUT, CITY, createVehicle, MoveMode, DeathCause, decode, encode, EXPOSURE_TICKS, idleInput, IMMUNITY_TICKS,
  initPhysics, MAX_HEALTH, PHARMACY, PLAZA_MEDIC, REVIVE_TICKS, TICK_HZ, TREAT_TICKS, ZOMBIE_PLAYER_RISE_TICKS,
  ZOMBIE_ZONE, type CareAction, type CareOrder,
} from '@game/shared';
import { Roster } from './roster';
import { Room } from './room';

beforeAll(() => initPhysics());

describe('Harbor Key survivor care', () => {
  let room: Room;
  let patient: number, helper: number;
  const game = () => room.zombies;
  const state = (id = patient) => game().stateFor(id);
  const care = (id = patient) => state(id).care;
  const player = (id: number) => room.state(id)!;
  const put = (id: number, x: number, z: number) => room.sim.setPlayer(id, { ...player(id), x, y: 0, z, vx: 0, vz: 0 });
  const run = (n = 1) => { for (let i = 0; i < n; i++) room.step(); };
  const hit = (id: number, cause: 0 | 2 = DeathCause.Other) => room.combat.hurt(id, 999, room.tick, 0, 'other', cause);
  function order(action: CareAction, actor = helper, target = patient): CareOrder {
    const rescue = action === 'revive' || action === 'drag';
    const q = { care: action, target: rescue || action === 'inject' ? target : 0, generation: rescue || action === 'ping'
      ? game().care.patients.get(target)!.bleedAt : state().wave, renew: false,
    purchases: state().squad.purchases, runId: state().squad.runId };
    game().care.request(actor, q, room.tick);
    return q;
  }
  function hold(q: CareOrder, n: number, actor = helper) {
    for (let i = 0; i < n; i++) {
      if (!(i % 15)) game().care.request(actor, { ...q, renew: true }, room.tick);
      run();
    }
  }
  function bite(id: number) {
    const z = [...game().zombies.values()][0]!;
    Object.assign(z, { x: player(id).x - 0.65, y: 0, z: player(id).z, biteAt: room.tick + 1, biteTarget: id, downUntil: 0 });
    run();
    z.downUntil = room.tick + 30000;
  }
  beforeEach(() => {
    room = new Room(CITY, { mode: 'zombies', peds: 0, traffic: 0, zombieStartPoints: 2000 });
    patient = room.addPlayer().id;
    helper = room.addPlayer().id;
    put(patient, ZOMBIE_ZONE.x, ZOMBIE_ZONE.z);
    put(helper, ZOMBIE_ZONE.x + 1, ZOMBIE_ZONE.z);
    run();
    game().waves.nextAt = room.tick;
    run();
    game().waves.nextAt += 30000;
    game().allies.clear();
    for (const z of game().zombies.values()) z.downUntil = room.tick + 30000;
  });
  afterEach(() => room.dispose());

  it('keeps the kit through an interrupted rescue and a clear, then grants conditional protection', () => {
    player(patient).health = 1;
    const kit = room.combat.kit(patient);
    bite(patient);
    expect(care()?.infection).toBe(15);
    expect(care(helper)?.infection).toBe(0);
    expect(player(patient).down).toBe(false);
    expect(room.snapshotPlayers().find(p => p.id === patient)).toMatchObject({ down: true, health: 1 });
    expect(game().awaitingNextRun(patient)).toBe(false);
    expect(room.tallyOf(patient).deaths).toBe(0);
    expect(room.combat.kit(patient)).toEqual(kit);
    expect(room.combat.hurt(patient, 100, room.tick)).toBe(false);
    expect(game().input(patient, { ...idleInput(1), buttons: Buttons.Fire, moveX: 1 }, room.tick)).toEqual(idleInput(1));
    order('ping', patient);
    expect(care(helper)?.patients[0]?.pingUntil).toBeGreaterThan(room.tick);
    const first = order('revive');
    run();
    expect(care()?.holds[0]?.endsAt).toBe(room.tick + REVIVE_TICKS);
    room.combat.hurt(helper, 1, room.tick);
    hold(first, 20);
    expect(care()?.holds).toEqual([]);
    const q = order('revive');
    run();
    const endsAt = room.tick + REVIVE_TICKS;
    game().waves.toSpawn = 0;
    for (const z of game().zombies.values()) game().damage(z.id, z.health, room.tick);
    hold(q, REVIVE_TICKS - 1);
    expect(state()).toMatchObject({ phase: 'breather', points: 2000, scrap: 220 });
    expect(player(patient).health).toBe(0);
    run();
    expect(player(patient).health).toBe(35);
    expect(care()).toMatchObject({ patients: [], holds: [], infection: 15, protectedUntil: endsAt + IMMUNITY_TICKS });
    expect(state().joined).toBe(true);
    expect(room.combat.kit(patient)).toEqual(kit);
    expect(game().care.protected(patient, room.tick)).toBe(true);
    game().input(patient, { ...idleInput(2), buttons: Buttons.Fire }, room.tick);
    expect(game().care.protected(patient, room.tick)).toBe(false);
    expect(state().left).toBe(0);
  });

  it('cancels on movement, disconnect, a lost heartbeat or an obstruction and never restores a stale command', () => {
    hit(patient); run();
    const q = order('revive');
    run();
    game().input(helper, { ...idleInput(1), moveX: 1 }, room.tick);
    expect(care()?.holds).toHaveLength(0);
    order('revive'); run();
    room.resetConnection(patient);
    expect(care()?.holds).toHaveLength(0);
    const resumed = state();
    expect(decode(encode(resumed))).toEqual(resumed);
    order('revive'); run(CARE_TIMEOUT + 2);
    expect(care()?.holds).toHaveLength(0);
    game().care.request(helper, { ...q, runId: q.runId + 1 }, room.tick); run();
    expect(care()?.holds).toHaveLength(0);
    order('revive'); run();
    game().barricades.panels.push({ x: 30.5, y: 0, z: -216, hp: 100, yaw: Math.PI / 2, id: 1 });
    run();
    expect(care()?.holds).toHaveLength(0);
  });

  it('moves both bodies at half walking speed, stopping before the patient hits timber', () => {
    hit(patient); run();
    const deadline = care()!.patients[0]!.bleedAt;
    order('drag'); run();
    const move = () => {
      room.receiveInputs(helper, [{ ...idleInput(room.tick), moveZ: -1, buttons: Buttons.Sprint }]);
      run();
    };
    for (let i = 0; i < 25; i++) move();
    expect(player(patient).z).toBeLessThan(-216.35);
    expect(player(patient).z).toBeGreaterThan(-216.7);
    expect(player(helper).z).toBeCloseTo(player(patient).z);
    game().barricades.panels.push({ x: 28.8, y: 0, z: player(patient).z - 0.75, hp: 100, yaw: 0, id: 1 });
    for (let i = 0; i < 16 && care()?.holds.length; i++) move();
    expect(care()?.holds).toHaveLength(0);
    expect(player(patient).z).toBeGreaterThan(-217);
    expect(care()?.patients[0]?.bleedAt).toBe(deadline);
  });

  it('releases the driving seat onto clear pavement and rejects deep water', () => {
    const v = createVehicle(1555, 30, -216, 0);
    v.driver = patient;
    room.sim.setVehicle(v);
    player(patient).vehicle = v.id;
    hit(patient); run();
    expect(player(patient).vehicle).toBe(0);
    expect(room.sim.vehicles.get(v.id)!.driver).toBe(0);
    expect(game().care.patients.has(patient)).toBe(true);
    expect(Math.hypot(player(patient).x - 30, player(patient).z + 216)).toBeLessThanOrEqual(3);
    const swimmer = room.addPlayer().id;
    run();
    player(swimmer).mode = MoveMode.Swim;
    hit(swimmer);
    game().step(++room.tick);
    expect(game().awaitingNextRun(swimmer)).toBe(true);
    expect(game().care.patients.has(swimmer)).toBe(false);
  });

  it('locks to the lower helper id and cancels even for a fully armored hit', () => {
    const other = room.addPlayer().id;
    put(other, 30, -215);
    put(helper, 18, -207.25);
    expect(game().buy(helper, 5, room.tick)).toBe(true);
    put(helper, 31, -216);
    hit(patient); run();
    order('drag', other);
    order('revive');
    run();
    expect(care()?.holds).toMatchObject([{ player: helper, action: 'revive' }]);
    bite(helper);
    expect(player(helper).health).toBe(MAX_HEALTH);
    expect(care()?.holds).toHaveLength(0);
    expect(care(helper)?.infection).toBe(0);
  });

  it('ends the run on simultaneous lethal hits and clears medical history at reset', () => {
    hit(patient); hit(helper); run();
    expect(game().waves.phase).toBe('over');
    expect(care()?.patients ?? []).toEqual([]);
    expect(game().awaitingNextRun(patient)).toBe(true);
    run(11 * TICK_HZ);
    expect(state()).toMatchObject({ phase: 'countdown', joined: true });
    expect(care()).toBeUndefined();
  });

  it('resolves a tie at the bleed deadline once, locking out ordinary respawn for a non-bite fatality', () => {
    const start = room.tick;
    hit(patient);
    const roster = new Roster();
    const sockets = new Map([[patient, {} as import('ws').WebSocket]]);
    const deaths = () => roster.update(room, sockets, new Map())?.players[0]?.deaths;
    run(BLEED_TICKS - REVIVE_TICKS - 1);
    expect(deaths()).toBe(0);
    const q = order('revive');
    run();
    expect(care()?.holds[0]?.endsAt).toBe(start + BLEED_TICKS);
    hold(q, REVIVE_TICKS);
    expect(deaths()).toBe(1);
    expect(game().awaitingNextRun(patient)).toBe(true);
    const left = state().left;
    run(ZOMBIE_PLAYER_RISE_TICKS + 10);
    expect(player(patient).health).toBe(0);
    expect(state().left).toBe(left);
    expect(room.tallyOf(patient).deaths).toBe(1);
  });

  it('pauses infection and queues an expired bite for the next fight without breaking the breather', () => {
    game().care.bite(patient, room.tick);
    hit(patient, DeathCause.Zombie); run();
    game().waves.toSpawn = 0;
    for (const z of game().zombies.values()) game().damage(z.id, z.health, room.tick);
    run(); expect(state().phase).toBe('breather');
    game().waves.nextAt = room.tick + 2000;
    room.tick += BLEED_TICKS - 3;
    run(); expect(game().awaitingNextRun(patient)).toBe(true);
    run(ZOMBIE_PLAYER_RISE_TICKS);
    expect(state().left).toBe(1);
    expect([...game().zombies.values()].some(z => z.health > 0)).toBe(false);
    game().waves.nextAt = room.tick;
    run();
    expect([...game().zombies.values()].filter(z => !z.scheduled)).toHaveLength(1);
  });

  it('identifies a terminal infection even at full health with no attacker nearby', () => {
    const notices: number[] = [];
    for (let i = 0; i < 9; i++) game().care.bite(patient, room.tick);
    expect(care()?.infection).toBe(95);
    run(5 * EXPOSURE_TICKS - 1);
    expect(player(patient).health).toBe(MAX_HEALTH);
    run();
    room.flushDeaths((id, message) => { if (id === patient) notices.push(message.cause); });
    expect(notices).toEqual([DeathCause.Infection]);
    expect(player(patient).health).toBe(0);
    expect(game().awaitingNextRun(patient)).toBe(true);
  });

  it('requires penetrating bites, pauses the fractional clock and bypasses rescue at 100%', () => {
    put(patient, 18, -207.25);
    expect(game().buy(patient, 5, room.tick)).toBe(true);
    put(patient, 30, -216);
    for (let i = 0; i < 4; i++) bite(patient);
    expect(care()).toBeUndefined();
    bite(patient);
    expect(care()?.infection).toBe(15);
    // No passive infection, warning deadline or banked partial second below 50%.
    run(2 * EXPOSURE_TICKS + 1);
    expect(care()).toMatchObject({ infection: 15, terminalAt: 0 });
    for (let i = 0; i < 3; i++) game().care.bite(patient, room.tick);
    run(EXPOSURE_TICKS + 1);
    expect(care()).toMatchObject({ infection: 45, terminalAt: 0 });
    game().care.bite(patient, room.tick);
    expect(care()).toMatchObject({ infection: 55, terminalAt: room.tick + 45 * EXPOSURE_TICKS });
    run(EXPOSURE_TICKS - 1);
    expect(care()?.infection).toBe(55);
    game().waves.phase = 'breather';
    run(20);
    expect(care()?.terminalAt).toBe(0);
    game().waves.phase = 'wave';
    run();
    expect(care()?.infection).toBe(56);
    for (let i = 0; i < 4; i++) game().care.bite(patient, room.tick);
    run(4 * EXPOSURE_TICKS - 1);
    expect(care()?.infection).toBe(99);
    hit(patient); run();
    expect(game().awaitingNextRun(patient)).toBe(true);
    expect(state().left).toBe(61);
    expect(care()?.patients ?? []).toHaveLength(0);
  });

  it('uses a pocket dose after two seconds on foot, preserving the pharmacy and refreshing at the next wave', () => {
    game().care.bite(patient, room.tick);
    const q = order('inject', patient);
    run();
    expect(care()?.holds).toMatchObject([{ action: 'inject', player: patient, target: patient, endsAt: room.tick + 2 * TICK_HZ }]);
    hold(q, TREAT_TICKS - 1, patient);
    expect(care()).toMatchObject({ used: false, infection: 15 });
    run();
    expect(care()).toMatchObject({ used: true, infection: 0, holds: [] });
    expect(care()?.cabinetUsed).toBeFalsy();
    room.resetConnection(patient);
    game().care.bite(patient, room.tick);
    order('inject', patient);
    run();
    expect(care()).toMatchObject({ used: true, infection: 15, holds: [] });

    put(patient, PHARMACY.x, PHARMACY.z);
    const cabinet = order('cabinet', patient);
    run();
    hold(cabinet, TREAT_TICKS, patient);
    expect(care()).toMatchObject({ used: true, cabinetUsed: true, infection: 0 });
    expect(state().scrap).toBe(120);

    game().care.bite(patient, room.tick);
    game().waves.phase = 'breather';
    run();
    expect(care()?.used).toBe(true);
    game().waves.nextAt = room.tick;
    run();
    expect(care()?.used).toBe(false);
    game().care.request(patient, q, room.tick);
    run();
    expect(care()?.holds).toEqual([]);
    const fresh = order('inject', patient);
    run();
    hold(fresh, TREAT_TICKS, patient);
    expect(care()).toMatchObject({ used: true, infection: 0 });
  });

  it('exposes infected teammates and spends only the injector’s dose', () => {
    game().care.bite(patient, room.tick);
    expect(care(helper)).toMatchObject({ infection: 0, infectedPeers: [patient] });
    const q = order('inject');
    run();
    expect(decode(encode(state(helper)))).toEqual(state(helper));
    hold(q, TREAT_TICKS);
    expect(care(helper)?.used).toBe(true);
    expect(care(helper)?.infectedPeers ?? []).toEqual([]);
    expect(care()?.infection ?? 0).toBe(0);
    expect(care()?.used).toBeFalsy();
    expect(state().scrap).toBe(120);
  });

  it('spends just one dose when two survivors try to inject the same player', () => {
    game().care.bite(patient, room.tick);
    const donor = order('inject');
    const self = order('inject', patient);
    run();
    for (let i = 0; i < TREAT_TICKS; i++) {
      if (!(i % 15)) {
        game().care.request(helper, { ...donor, renew: true }, room.tick);
        game().care.request(patient, { ...self, renew: true }, room.tick);
      }
      run();
    }
    expect(care()?.infection ?? 0).toBe(0);
    expect([patient, helper].filter(id => care(id)?.used)).toHaveLength(1);
  });

  it('interrupts an injection on damage or disconnect on either side and rejects late renewals', () => {
    game().care.bite(patient, room.tick);
    for (const id of [helper, patient]) {
      const q = order('inject');
      run();
      expect(care()?.holds).toHaveLength(1);
      room.combat.hurt(id, 1, room.tick);
      hold(q, TREAT_TICKS);
      expect(care()?.infection).toBe(15);
      expect(care(helper)?.used).toBeFalsy();
      order('inject'); run();
      expect(care()?.holds).toHaveLength(1);
      room.resetConnection(id);
      expect(care()?.holds).toHaveLength(0);
    }
    const stale = order('inject');
    run(CARE_TIMEOUT + 2);
    hold(stale, TREAT_TICKS);
    expect(care()).toMatchObject({ infection: 15, holds: [] });
    expect(care(helper)?.used).toBeFalsy();
  });

  it('rechecks reach, cover and standing status before spending a teammate’s dose', () => {
    order('inject'); run();
    expect(care()?.holds ?? []).toEqual([]);
    game().care.bite(patient, room.tick);
    const q = order('inject'); run();
    hold(q, TREAT_TICKS - 1);
    put(patient, ZOMBIE_ZONE.x - 3, ZOMBIE_ZONE.z);
    run();
    expect(care()).toMatchObject({ infection: 15, holds: [] });
    put(patient, ZOMBIE_ZONE.x, ZOMBIE_ZONE.z);
    order('inject'); run();
    expect(care()?.holds).toHaveLength(1);
    game().barricades.panels.push({ x: 30.5, y: 0, z: -216, hp: 100, yaw: Math.PI / 2, id: 1 });
    run();
    expect(care()?.holds).toHaveLength(0);
    game().barricades.panels.pop();
    hit(patient); run();
    order('inject'); run();
    expect(care(helper)?.infectedPeers ?? []).toEqual([]);
    expect(care(helper)?.used).toBeFalsy();
    expect(care()?.holds).toHaveLength(0);
  });

  it('keeps the pharmacy separate from the case and charges a second dose only on completion', () => {
    put(patient, 18, -247.75); run();
    expect(state().squad.searched & 8).toBe(8);
    game().care.bite(patient, room.tick);
    put(patient, PHARMACY.x, PHARMACY.z); run();
    expect(care()?.backup).toBe(false);
    const q = order('cabinet', patient); run();
    hold(q, TREAT_TICKS, patient);
    expect(care()).toMatchObject({ infection: 0, used: false, cabinetUsed: true, terminalAt: 0 });
    game().care.bite(patient, room.tick);
    put(patient, PLAZA_MEDIC.x, PLAZA_MEDIC.z); run();
    const scrap = state().scrap;
    const paid = order('emergency', patient); run();
    hold(paid, TREAT_TICKS - 1, patient);
    expect(state().scrap).toBe(scrap);
    run();
    expect(state().scrap).toBe(scrap - 60);
    expect(care()?.infection).toBe(0);
    expect(care(helper)).toBeUndefined();
  });

  it('rechecks a paid quote at completion and renews the free allowance only with the wave number', () => {
    game().care.bite(patient, room.tick);
    put(patient, PHARMACY.x, PHARMACY.z);
    const free = order('cabinet', patient); run();
    hold(free, TREAT_TICKS, patient);
    game().care.bite(patient, room.tick);
    put(patient, PLAZA_MEDIC.x, PLAZA_MEDIC.z);
    const paid = order('emergency', patient); run();
    expect(care()?.holds[0]?.action).toBe('emergency');
    game().squad.spend(15);
    hold(paid, TREAT_TICKS, patient);
    expect(state().scrap).toBe(105);
    expect(care()?.infection).toBeGreaterThan(0);
    game().waves.phase = 'breather';
    run(); expect(care()?.cabinetUsed).toBe(true);
    game().waves.nextAt = room.tick;
    run(); expect(care()?.cabinetUsed).toBeFalsy();
  });

  it('offers the same free dose at the plaza after a pharmacy fire and complete destruction', () => {
    const b = room.sim.destruction.buildings.find(b => b.id === 'deco-e1')!;
    game().care.bite(patient, room.tick); run();
    expect(care()?.backup).toBe(false);
    room.buildingFire.light(room.buildingFire.cells.inBuilding(b.index)[0]!, room.tick);
    run(); expect(care()?.backup).toBe(true);
    room.buildingFire.restore(b.index);
    room.sim.breakChunks(Array.from({ length: b.count }, (_, i) => b.first + i));
    put(patient, PLAZA_MEDIC.x, PLAZA_MEDIC.z); run();
    expect(care()?.backup).toBe(true);
    const q = order('backup', patient); run();
    hold(q, TREAT_TICKS, patient);
    expect(care()).toMatchObject({ infection: 0, used: false, cabinetUsed: true });
    expect(player(patient).health).toBe(MAX_HEALTH);
    expect(state().scrap).toBe(120);
  });
});
