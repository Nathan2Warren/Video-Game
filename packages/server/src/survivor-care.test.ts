import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  BLEED_TICKS, Buttons, CARE_TIMEOUT, CITY, createVehicle, MoveMode, DeathCause, decode, encode, idleInput, IMMUNITY_TICKS,
  initPhysics, MAX_HEALTH, REVIVE_TICKS, TICK_HZ, zombieBite, ZOMBIE_PLAYER_RISE_TICKS,
  PRONE_SPEED, Stance, Weapon, ZOMBIE_ZONE, type CareOrder,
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
  function order(action: 'revive' | 'drag' | 'ping', actor = helper, target = patient): CareOrder {
    const q = { care: action, target: action === 'ping' ? 0 : target, generation: game().care.patients.get(target)!.bleedAt, renew: false,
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
    expect(player(patient).down).toBe(false);
    expect(room.snapshotPlayers().find(p => p.id === patient)).toMatchObject({ down: true, health: 1 });
    expect(game().awaitingNextRun(patient)).toBe(false);
    expect(room.tallyOf(patient).deaths).toBe(0);
    expect(room.combat.kit(patient)).toEqual(kit);
    expect(room.combat.hurt(patient, 100, room.tick)).toBe(false);
    const attempt = { ...idleInput(1), moveX: 1, pitch: 0.25, view: room.tick };
    expect(game().input(patient, { ...attempt, select: Weapon.Carbine, buttons: Buttons.Fire | Buttons.Sprint | Buttons.Use | Buttons.Jump }, room.tick))
      .toEqual({ ...attempt, buttons: Buttons.Fire });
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
    expect(care()).toMatchObject({ patients: [], holds: [], protectedUntil: endsAt + IMMUNITY_TICKS });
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

  it('crawls and fires only the sidearm without crossing a panel or losing the equipped primary', () => {
    room.combat.give(patient, Weapon.Carbine, room.tick);
    room.combat.draw(patient, Weapon.Carbine, room.tick);
    const arms = room.combat.arms.get(patient)!;
    const bullets = arms.ammo[Weapon.Sidearm]!, rifle = arms.ammo[Weapon.Carbine]!;
    hit(patient); run();
    const deadline = care()!.patients[0]!.bleedAt;
    const move = (fire = false) => {
      room.receiveInputs(patient, [{ ...idleInput(room.tick), moveZ: -1, select: Weapon.Carbine,
        buttons: Buttons.Sprint | Buttons.Jump | Buttons.Use | (fire ? Buttons.Fire : 0) }]);
      run();
    };
    for (let i = 0; i < TICK_HZ; i++) move(i === 10);
    expect(player(patient).z).toBeGreaterThanOrEqual(ZOMBIE_ZONE.z - PRONE_SPEED);
    expect(player(patient).z).toBeLessThan(ZOMBIE_ZONE.z - PRONE_SPEED * 0.75);
    expect(room.snapshotPlayers().find(p => p.id === patient)).toMatchObject({
      down: true, health: 1, vehicle: 0, stance: Stance.Prone, weapon: Weapon.Sidearm, ammo: bullets - 1,
    });
    const barrier = player(patient).z - 0.55;
    game().barricades.panels.push({ x: player(patient).x, y: 0, z: barrier, hp: 100, yaw: 0, id: 1 });
    for (let i = 0; i < 2 * TICK_HZ; i++) move();
    expect(player(patient).z).toBeGreaterThan(barrier + 0.29);
    expect(care()?.patients[0]?.bleedAt).toBe(deadline);
    expect(arms.ammo[Weapon.Carbine]).toBe(rifle);
    expect(arms.weapon).toBe(Weapon.Carbine);
    const revive = order('revive'); run();
    const here = player(patient).z;
    room.receiveInputs(patient, [{ ...idleInput(room.tick), moveZ: 1 }]);
    hold(revive, REVIVE_TICKS);
    expect(player(patient).z).toBe(here);
    expect(room.snapshotPlayers().find(p => p.id === patient)).toMatchObject({ down: false, weapon: Weapon.Carbine, ammo: rifle });
  });

  it('gives control to the dragger and releases the pistol when the drag stops', () => {
    hit(patient); run();
    const intent = { ...idleInput(1), moveX: -1, buttons: Buttons.Fire | Buttons.Reload };
    order('drag'); run();
    expect(game().input(patient, intent, room.tick)).toEqual(idleInput(1));
    game().care.cancel(helper);
    expect(game().input(patient, intent, room.tick)).toEqual(intent);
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

  it('gives both players two minutes and accepts a revive one tick before expiry', () => {
    const deadline = room.tick + 120 * TICK_HZ;
    hit(patient);
    run();
    for (const id of [helper, patient]) {
      expect(care(id)?.patients).toMatchObject([{ id: patient, bleedAt: deadline }]);
    }
    // The first step starts the hold. Leave one more tick before bleed-out.
    room.tick = deadline - REVIVE_TICKS - 2;
    const q = order('revive');
    run();
    expect(care()?.holds[0]?.endsAt).toBe(deadline - 1);
    hold(q, REVIVE_TICKS);
    expect(room.tick).toBe(deadline - 1);
    expect(game().isPlaying(patient)).toBe(true);
    run();
    expect(room.tallyOf(patient).deaths).toBe(0);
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

  it('queues one rise after a fatal bite for the next fight without breaking the breather', () => {
    player(patient).health = 1;
    bite(patient);
    expect(care()?.patients).toHaveLength(1);
    game().waves.toSpawn = 0;
    for (const z of game().zombies.values()) game().damage(z.id, z.health, room.tick);
    run(); expect(state().phase).toBe('breather');
    game().waves.nextAt = room.tick + BLEED_TICKS + ZOMBIE_PLAYER_RISE_TICKS;
    room.tick = care()!.patients[0]!.bleedAt - 1;
    run(); expect(game().awaitingNextRun(patient)).toBe(true);
    run(ZOMBIE_PLAYER_RISE_TICKS);
    expect(state().left).toBe(1);
    expect([...game().zombies.values()].some(z => z.health > 0)).toBe(false);
    game().waves.nextAt = room.tick;
    run();
    expect([...game().zombies.values()].filter(z => !z.scheduled)).toHaveLength(1);
  });

  it('applies only direct damage even after repeated bites and a long wave', () => {
    for (let i = 0; i < 10; i++) {
      player(patient).health = MAX_HEALTH;
      bite(patient);
      expect(player(patient).health).toBe(MAX_HEALTH - zombieBite(1));
      expect(care()).toBeUndefined();
      expect(care(helper)).toBeUndefined();
    }
    run(100 * TICK_HZ);
    expect(player(patient).health).toBeGreaterThan(0);
    expect(state().joined).toBe(true);
    expect(room.tallyOf(patient).deaths).toBe(0);
  });
});
