import { beforeAll, describe, expect, it } from 'vitest';
import {
  Buttons, decode, encode, initPhysics, MAX_PEDS_PER_SNAPSHOT, PED_HEALTH, serviceSpot, VolleyFrame,
  VolleyPhase, type InputCommand,
} from '@game/shared';
import { LUMMUS_COURTS } from '@game/shared/miami-lummus-courts';
import { oceanParties, runnerAt } from '@game/shared/miami-ocean-life';
import { isOceanPed } from '@game/shared/ocean-ids';
import { Room } from './room';

beforeAll(() => initPhysics());
const parties = oceanParties(() => 0);
const runner = parties.find(a => a.run !== undefined)!;
const table = parties.find(p => p.people.some(a => a.act === 'serveTable'))!;
const game = parties.find(p => p.game?.court === 7)!;
const setup = (hour = 14) => {
  const room = new Room(undefined, { day: { length: 0, start: hour } });
  const join = () => room.addPlayer().id;
  const put = (id: number, { x, z }: { x: number; z: number }) => {
    const y = room.sim.physics.roadAt(x, z);
    Object.assign(room.sim.players.get(id)!, { x, y, z, vx: 0, vz: 0, yaw: 0 });
    room.sim.physics.placeCharacter(id, x, y, z);
  };
  const run = (n: number) => { for (let i = 0; i < n; i++) room.step(); };
  let seq = 0;
  const press = (id: number, buttons: number, count = 1, yaw = 0) => {
    const input: InputCommand[] = Array.from({ length: count + 1 }, (_, i) => ({ seq: ++seq, buttons: i === count ? 0 : buttons, moveX: 0, moveZ: 0, yaw }));
    room.receiveInputs(id, input);
    run(count + 2);
  };
  const visible = (id: number) => room.ocean!.visible(id, room.snapshotPeds());
  return { room, join, put, run, press, visible };
};

describe('Ocean Drive', () => {
  it('shares one roster, only sends nearby groups and frees them once the last visitor leaves', () => {
    const { room, join, put, run, visible } = setup();
    const a = join(), b = join();
    run(5);
    const local = (id: number) => visible(id).filter(p => isOceanPed(p.id));
    expect(local(a)).toHaveLength(0);
    put(a, table.centre);
    run(6);
    const diner = table.people[0]!;
    expect(local(a).find(p => p.id === diner.id)).toMatchObject({ serverHeight: true, health: PED_HEALTH });
    expect(room.peds.peds.get(diner.id)?.stance).toBe(1);
    expect(local(a).length).toBeLessThan(100);
    expect(local(b)).toHaveLength(0);
    put(b, table.centre);
    run(6);
    expect(local(b).filter(p => p.id === diner.id)).toHaveLength(1);
    expect(visible(b).length).toBeLessThanOrEqual(MAX_PEDS_PER_SNAPSHOT);
    put(a, { x: 0, z: 0 });
    run(6);
    expect(room.peds.isAlive(diner.id)).toBe(true);
    put(b, { x: 0, z: 0 });
    run(6);
    expect([...room.peds.peds.keys()].some(isOceanPed)).toBe(false);
  });

  it('bounds packets for players spread along the strip, keeping local targets ahead of distant groups', () => {
    const { room, put, join, run, visible } = setup();
    const observers: [number, number][] = [];
    for (const p of parties.filter(p => p.supports).filter((_, i) => i % 12 === 0)) {
      const id = join();
      put(id, p.centre);
      observers.push([id, p.people[0]!.id]);
    }
    run(6);
    expect(room.snapshotPeds().length).toBeGreaterThan(MAX_PEDS_PER_SNAPSHOT);
    for (const [id, actor] of observers) {
      const packet = visible(id);
      expect(packet.length).toBeLessThanOrEqual(MAX_PEDS_PER_SNAPSHOT);
      expect(packet.some(p => p.id === actor)).toBe(true);
    }
  });

  it('a real shot hits a server at the café and sends bystanders running', () => {
    const { room, join, put, run } = setup();
    const id = join();
    const a = table.people.find(p => p.act === 'serveTable')!;
    put(id, { x: a.x - .55, z: a.z + 3 });
    run(8);
    room.receiveInputs(id, [{ seq: 1, moveX: 0, moveZ: 0, yaw: 0, pitch: -.09, view: room.tick, buttons: Buttons.Fire }]);
    run(1);
    expect(room.combat.takeShots().at(-1)?.target).toBe(a.id);
    expect(room.peds.peds.get(a.id)!.health).toBeLessThan(PED_HEALTH);
    run(20);
    expect(table.people.some(p => {
      const actor = room.peds.peds.get(p.id)!;
      return actor.fleeUntil > room.tick && !actor.act && Math.hypot(p.x - actor.x, p.z - actor.z) > .5;
    })).toBe(true);
  });

  it('throws the person on the struck chair and staggers the others as they get up', () => {
    const { room, join, put, run } = setup();
    const four = parties.find(p => p.supports && p.people.length === 4)!;
    put(join(), { x: four.centre.x + 5, z: four.centre.z });
    run(8);
    const [first, ...rest] = four.people.map(a => room.peds.peds.get(a.id)!);
    const neighbours = parties.filter(p => p.supports && p !== four &&
      Math.hypot(p.centre.x - four.centre.x, p.centre.z - four.centre.z) < 7);
    const witness = room.peds.peds.get(neighbours[0]!.people[0]!.id)!;
    const start = first!.x;
    room.sim.props.knocked.set(four.supports![1]!, { at: room.tick, vx: 8, vz: 0 });
    run(1);
    expect(first!.downUntil).toBeGreaterThan(room.tick);
    expect(first!.x).toBeGreaterThan(start);
    expect(first!.health).toBe(PED_HEALTH);
    expect(rest.every(p => p.stance === 1 && !p.downUntil)).toBe(true);
    expect(witness.stance).toBe(1);
    const departures = new Set<number>();
    for (let i = 0; i < 14; i++) {
      run(1);
      departures.add(rest.filter(p => !p.act).length);
    }
    expect([...departures]).toEqual([0, 1, 2, 3]);
    expect(rest.every(p => p.speed > 0 && !p.downUntil)).toBe(true);
    run(7);
    expect(witness.speed).toBeGreaterThan(0);
    expect(witness.health).toBe(PED_HEALTH);
    expect(witness.downUntil).toBeFalsy();
    expect(first!.downUntil).toBeGreaterThan(room.tick);
  });

  it('a moving car hits the jogger and the route cannot pull the body back into a run', () => {
    const { room, join, put, run } = setup();
    const id = join();
    const at = runnerAt(runner.run!, 0);
    put(id, { x: at.x - 6, z: at.z });
    run(6);
    const victim = room.peds.peds.get(runner.people[0]!.id)!;
    const car = room.sim.vehicles.get(1)!;
    room.sim.setVehicle({ ...car, x: victim.x, y: victim.y, z: victim.z + 4, yaw: 0, speed: 18 });
    run(12);
    expect(victim.health).toBeLessThan(PED_HEALTH);
    const body = room.snapshotPeds().find(p => p.id === victim.id)!;
    expect(body.act).toBeUndefined();
    expect(body.down || !body.health).toBe(true);
  });

  it('plays doubles on the rotated court, serves, shares the flight and leaves', () => {
    const { room, join, put, run, press } = setup();
    const a = join(), b = join();
    const frame = new VolleyFrame(8);
    put(a, frame.world(serviceSpot(3)));
    put(b, frame.world(serviceSpot(0)));
    run(10);
    const match = room.ocean!.selected(a)!;
    expect(match.frame?.number).toBe(8);
    expect(match.athleteIds().sort()).toEqual(game.people.map(p => p.id));
    expect(room.ocean!.selected(b)).toBe(match);
    press(a, Buttons.Use);
    press(b, Buttons.Use);
    expect(match.players).toEqual([b, 0, 0, a]);
    press(a, Buttons.Fire, 17, frame.court.yaw);
    expect(match.phase).toBe(VolleyPhase.Rally);
    const state = match.state();
    expect(state.flight?.kind).toBe('serve');
    expect(decode(encode(state))).toMatchObject({ court: 8, players: state.players, flight: { serial: state.flight!.serial } });
    expect(decode(encode({ ...state, background: true }))).toMatchObject({ court: 8, background: true });
    expect(room.combat.takeShots()).toHaveLength(0);
    press(a, Buttons.Use);
    expect(match.isPlaying(a)).toBe(false);
    room.removePlayer(b);
    expect(match.isPlaying(b)).toBe(false);
  });

  it('pauses play while an athlete is down, without routing a held serve to a weapon', () => {
    const { room, join, put, run, press } = setup();
    const id = join();
    put(id, new VolleyFrame(8).world(serviceSpot(3)));
    run(6);
    press(id, Buttons.Use);
    const match = room.ocean!.playing(id)!;
    const victim = match.athleteIds()[0]!;
    room.peds.knockDown(victim, room.tick, 0, 0, 20);
    run(2);
    expect(match.phase).toBe(VolleyPhase.Interrupted);
    press(id, Buttons.Fire);
    expect(room.combat.takeShots()).toHaveLength(0);
    expect(room.peds.peds.get(victim)!.downUntil).toBeGreaterThan(room.tick);
    press(id, Buttons.Use);
    expect(room.ocean!.playing(id)).toBeUndefined();
  });

  it('keeps simultaneous neighbouring games separate and clears spectators when everyone leaves', () => {
    const { room, join, put, run, press } = setup();
    const a = join(), b = join();
    put(a, new VolleyFrame(8).world(serviceSpot(3)));
    put(b, new VolleyFrame(9).world(serviceSpot(0)));
    run(6);
    press(a, Buttons.Use);
    press(b, Buttons.Use);
    expect(room.ocean!.playing(a)?.frame?.number).toBe(8);
    expect(room.ocean!.playing(b)?.frame?.number).toBe(9);
    expect(room.ocean!.playing(a)?.isPlaying(b)).toBe(false);
    room.removePlayer(a);
    room.removePlayer(b);
    run(6);
    expect(room.ocean!.matches.size).toBe(0);
    expect([...room.peds.peds.keys()].some(isOceanPed)).toBe(false);
  });

  it('maps all active games onto the actual tape, including short courts, and respects night activity', () => {
    const { room, put, join, run } = setup(22);
    const a = join();
    for (const party of parties.filter(p => p.game)) {
      const frame = new VolleyFrame(party.game!.court + 1);
      const at = frame.world(serviceSpot(3));
      expect(Math.hypot(at.x - frame.court.x, at.z - frame.court.z)).toBeGreaterThan(frame.court.halfLength);
      expect(frame.local(at.x, at.z).z).toBeCloseTo(serviceSpot(3).z);
    }
    put(a, LUMMUS_COURTS[0]!);
    run(7);
    expect(room.ocean!.selected(a)).toBeUndefined();
    put(a, game.centre);
    run(7);
    expect(room.ocean!.selected(a)?.frame?.number).toBe(8);
  });
});
