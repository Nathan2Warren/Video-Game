import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Buttons, CITY, decode, encode, initPhysics, MessageType, RESCUE_WINDOW, REVIVE_HEALTH, REVIVE_TICKS, TICK_HZ } from '@game/shared';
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
    room.zombies.waves.nextAt = 3000;
    room.combat.hurt(patient, 999, room.tick);
    room.step();
  });
  afterEach(() => room.dispose());

  function hold(ticks: number) {
    for (let i = 0; i < ticks; i++) {
      if (i % (TICK_HZ / 2) === 0) room.zombies.holdRevive(helper, patient, room.tick);
      room.step();
    }
  }

  it('sends only changes, keeps the kit and rejoins at the last tick of an uninterrupted channel', () => {
    const z = room.zombies;
    const kit = room.combat.kit(patient);
    expect(z.stateFor(patient).rescue?.until).toBe(1 + RESCUE_WINDOW);
    hold(REVIVE_TICKS - 1);
    expect(z.isPlaying(patient)).toBe(false);
    const state = z.stateFor(helper);
    expect(state.rescue).toMatchObject({ patient, helper, endsAt: room.tick + 1 });
    expect(decode(encode(state))).toEqual(state);
    const action = { type: MessageType.ZombieAction, revive: patient } as const;
    expect(decode(encode(action))).toEqual(action);
    expect(() => decode(encode(action).slice(0, -1))).toThrow();
    expect(() => decode(encode(state).slice(0, -1))).toThrow();
    z.flush([helper, patient], () => {});
    z.flush([helper, patient], () => { throw new Error('resent an unchanged clock'); });
    room.step();
    expect(z.isPlaying(patient)).toBe(true);
    expect(z.stateFor(patient).rescue).toBeUndefined();
    expect(room.sim.players.get(patient)!.health).toBe(REVIVE_HEALTH);
    expect(room.combat.kit(patient)).toEqual(kit);
    expect(room.tallyOf(patient).deaths).toBe(0);
  });

  it('takes infected damage on the very tick of revival without attacking first', () => {
    hold(REVIVE_TICKS);
    expect(room.sim.players.get(patient)!.health).toBe(REVIVE_HEALTH);
    room.zombies['strike'](patient, 7, room.tick);
    expect(room.sim.players.get(patient)!.health).toBe(REVIVE_HEALTH - 7);
  });

  it('cancels on movement, damage, release, disconnect, blocked sight, range or missing renewals', () => {
    const z = room.zombies;
    const idle = () => expect(z.stateFor(patient).rescue?.helper).toBe(0);
    hold(10);
    z.input(helper, { seq: 1, buttons: Buttons.Jump, moveX: 0, moveZ: 0, yaw: 0 }, room.tick);
    idle();
    hold(10);
    room.combat.hurt(helper, 1, room.tick);
    idle();
    hold(10);
    z.holdRevive(helper, 0, room.tick);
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
    for (let t = 0; t <= TICK_HZ; t++) room.step();
    idle();
    hold(10);
    room.sim.setPlayer(helper, { ...p, x: p.x + 3 });
    room.step();
    idle();
    expect(z.stateFor(helper).rescue).toBeUndefined();
  });

  it('permits one helper, gives expiry priority and settles a death once', () => {
    const third = room.addPlayer().id;
    room.step();
    const expiry = room.zombies.stateFor(patient).rescue!.until;
    room.tick = expiry - REVIVE_TICKS;
    hold(1);
    room.zombies.holdRevive(third, patient, room.tick);
    expect(room.zombies.stateFor(patient).rescue?.helper).toBe(helper);
    hold(REVIVE_TICKS - 1);
    expect(room.zombies.stateFor(patient).rescue).toBeUndefined();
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
    expect(room.zombies.stateFor(patient).rescue).toBeUndefined();
  });
});
