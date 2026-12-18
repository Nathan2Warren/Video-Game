import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Buttons, CITY, decode, encode, initPhysics, MessageType, BLEED_TICKS, CARE_TIMEOUT, REVIVE_HP, REVIVE_TICKS, TICK_HZ } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

describe('Survival rescues', () => {
  let room: Room;
  let helper: number, patient: number;
  beforeEach(() => {
    room = new Room(CITY, { mode: 'zombies', peds: 0, traffic: 0 });
    helper = room.addPlayer().id;
    patient = room.addPlayer().id;
    room.step();
    room.zombies.waves.nextAt = room.tick;
    room.step();
    room.zombies.waves.nextAt = room.tick + BLEED_TICKS + TICK_HZ;
    room.zombies.allies.clear();
    for (const z of room.zombies.zombies.values()) z.downUntil = room.zombies.waves.nextAt;
    for (const [id, z] of [[helper, -216], [patient, -214.8]] as const) {
      room.sim.setPlayer(id, { ...room.state(id)!, x: 30, z, y: 0, vx: 0, vz: 0 });
    }
    room.combat.hurt(patient, 999, room.tick);
    room.step();
  });
  afterEach(() => room.dispose());

  const down = () => room.zombies.care.patients.get(patient);
  const channel = () => room.zombies.stateFor(patient).care?.holds.find(h => h.action === 'revive');
  function order(id: number, release = false) {
    const { runId, purchases } = room.zombies.stateFor(id).squad;
    return { type: MessageType.ZombieAction, care: release ? 'release' : 'revive', runId, purchases,
      generation: down()!.bleedAt, target: release ? 0 : patient, renew: !release && channel()?.player === id } as const;
  }
  function hold(ticks: number) {
    for (let i = 0; i < ticks; i++) {
      if (i % (TICK_HZ / 2) === 0) room.zombies.care.request(helper, order(helper), room.tick);
      room.step();
    }
  }

  it('sends only changes, keeps the kit and rejoins at the last tick of an uninterrupted channel', () => {
    const z = room.zombies;
    const kit = room.combat.kit(patient);
    expect(down()?.bleedAt).toBe(2 + BLEED_TICKS);
    hold(REVIVE_TICKS);
    expect(z.isPlaying(patient)).toBe(false);
    const state = z.stateFor(helper);
    expect(channel()).toMatchObject({ target: patient, player: helper, endsAt: room.tick + 1 });
    expect(decode(encode(state))).toEqual(state);
    const action = order(helper);
    expect(decode(encode(action))).toEqual(action);
    expect(() => decode(encode(action).slice(0, -1))).toThrow();
    expect(() => decode(encode(state).slice(0, -1))).toThrow();
    z.flush([helper, patient], () => {});
    z.flush([helper, patient], () => { throw new Error('resent an unchanged clock'); });
    room.step();
    expect(z.isPlaying(patient)).toBe(true);
    expect(down()).toBeUndefined();
    expect(room.sim.players.get(patient)!.health).toBe(REVIVE_HP);
    expect(room.combat.kit(patient)).toEqual(kit);
    expect(room.tallyOf(patient).deaths).toBe(0);
  });

  it('shields a completed rescue until the first attack, including on the revival tick', () => {
    hold(REVIVE_TICKS + 1);
    room.zombies['strike'](patient, 7, room.tick);
    expect(room.sim.players.get(patient)!.health).toBe(REVIVE_HP);
    room.zombies.input(patient, { seq: 1, buttons: Buttons.Fire, moveX: 0, moveZ: 0, yaw: 0 }, room.tick);
    room.zombies['strike'](patient, 7, room.tick);
    expect(room.sim.players.get(patient)!.health).toBe(REVIVE_HP - 7);
  });

  it('cancels on movement, damage, release, disconnect, blocked sight, range or missing renewals', () => {
    const z = room.zombies;
    const idle = () => expect(channel()).toBeUndefined();
    hold(10);
    z.input(helper, { seq: 1, buttons: Buttons.Jump, moveX: 0, moveZ: 0, yaw: 0 }, room.tick);
    idle();
    hold(10);
    room.combat.hurt(helper, 1, room.tick);
    idle();
    hold(10);
    z.care.request(helper, order(helper, true), room.tick);
    idle();
    hold(10);
    room.resetConnection(helper);
    idle();
    hold(10);
    const p = room.sim.players.get(helper)!;
    z.barricades.panels.push({ id: 1, x: p.x, z: p.z + 0.6, y: 0, yaw: 0, hp: 120 });
    room.step();
    idle();
    z.barricades.panels.length = 0;
    hold(10);
    for (let t = 0; t <= CARE_TIMEOUT; t++) room.step();
    idle();
    hold(10);
    room.sim.setPlayer(helper, { ...p, x: p.x + 3 });
    room.step();
    idle();
    expect(down()).toBeDefined();
  });

  it('permits one helper, gives expiry priority and settles a death once', () => {
    const third = room.addPlayer().id;
    room.step();
    room.sim.setPlayer(third, { ...room.state(third)!, x: 31, z: -214.8, y: 0 });
    room.tick = down()!.bleedAt - REVIVE_TICKS - 1;
    hold(1);
    room.zombies.care.request(third, order(third), room.tick);
    room.step();
    expect(channel()?.player).toBe(helper);
    hold(REVIVE_TICKS - 1);
    expect(down()).toBeUndefined();
    expect(room.zombies.isPlaying(patient)).toBe(false);
    room.step();
    expect(room.tallyOf(patient).deaths).toBe(1);
    expect(room.sim.players.get(patient)!.health).toBe(0);
  });

  it('ends immediately if the last standing helper falls', () => {
    hold(1);
    room.combat.hurt(helper, 999, room.tick);
    room.step();
    expect(room.zombies.waves.phase).toBe('over');
    expect(down()).toBeUndefined();
  });
});
