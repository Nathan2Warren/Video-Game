import { beforeAll, expect, it, onTestFinished } from 'vitest';
import {
  CITY, decode, encode, FORT_COST, fortTicks, initPhysics, MessageType, preparationTicks, ProtocolError, READY_WARNING_TICKS,
  SOCKETS, TICK_HZ, ZombieCodecError, type PrepVote,
} from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

function start(mode: 'zombies' | 'crossing' = 'zombies') {
  const room = new Room(CITY, { mode, traffic: 0, peds: 0 });
  onTestFinished(() => room.dispose());
  const id = room.addPlayer().id;
  const game = room.zombies;
  const w = game.waves;
  const step = (n = 1) => { while (n-- > 0) room.step(); };
  const vote = (actor = id, prep = true) => game.voteReady(actor, { runId: w.runId, nextAt: w.nextAt, prep }, room.tick);
  step();
  return { id, game, w, room, step, vote };
}

it('offers time to build and doubles normal breaks before each Brute wave', () => {
  const { room, w, step } = start();
  expect(w.nextAt - room.tick).toBe(90 * TICK_HZ);
  for (const wave of [1, 4, 5, 9, 14, 20]) {
    Object.assign(w, { phase: 'wave', wave, quota: 1, resolved: 1, toSpawn: 0, nextAt: room.tick + 40 });
    step();
    expect(w.phase).toBe('breather');
    expect(w.nextAt - room.tick).toBe((wave % 5 === 4 ? 60 : 30) * TICK_HZ);
  }
});

it('keeps Last Crossing on its existing clock and rejects prep votes there', () => {
  const { id, room, w, game, vote, step } = start('crossing');
  const end = w.nextAt;
  expect(end - room.tick).toBe(6 * TICK_HZ);
  expect(preparationTicks(5, true)).toBe(10 * TICK_HZ);
  expect(game.stateFor(id).prep).toBeUndefined();
  vote();
  step();
  expect(w.nextAt).toBe(end);
});

it('lets solo players install defenses before a vote without granting extra scrap', () => {
  const { game, w, room, vote, step, id } = start();
  const board = SOCKETS[1]!;
  const p = room.state(id)!;
  room.sim.setPlayer(id, { ...p, x: board.x + Math.sin(board.yaw), z: board.z + Math.cos(board.yaw), vx: 0, vz: 0, y: 0 });
  const quote = { care: 'board', target: board.id, generation: board.id, renew: false, runId: w.runId, purchases: 0 } as const;
  game.care.request(id, quote, room.tick);
  step();
  for (let t = 0; t < fortTicks('board'); t++) {
    if (!(t % 15)) game.care.request(id, { ...quote, renew: true }, room.tick);
    step();
  }
  expect(game.barricades.panels[0]?.socket).toBe(board.id);
  expect(game.squad.scrap).toBe(120 - FORT_COST.board);
  vote();
  step();
  expect(w.nextAt - room.tick).toBe(READY_WARNING_TICKS);
  step(READY_WARNING_TICKS - 1);
  expect(w.phase).toBe('countdown');
  step();
  expect(w.phase).toBe('wave');
  expect(game.stateFor(id).prep).toBeUndefined();
  expect(game.squad.scrap).toBe(120 - FORT_COST.board);
  expect(game.barricades.panels[0]?.socket).toBe(board.id);
});

it('counts only connected survivors and ignores duplicates and stale ballots', () => {
  const { game, w, room, vote, step, id } = start();
  const b = room.addPlayer().id;
  step();
  const old = { runId: w.runId, nextAt: w.nextAt, prep: true };
  for (const invalid of [{ ...old, runId: 7 }, { ...old, nextAt: 2 }]) game.voteReady(id, invalid, room.tick);
  vote(999);
  step();
  expect(game.stateFor(b).prep).toEqual({ eligible: 2, ready: 0, mine: false });
  vote();
  vote();
  step();
  expect(w.nextAt).toBe(old.nextAt);
  expect(game.stateFor(b).prep).toEqual({ eligible: 2, ready: 1, mine: false });
  vote(id, false);
  step();
  expect(game.stateFor(b).prep?.ready).toBe(0);
  vote(b);
  game.connection(b, true);
  game.connection(b, false);
  step();
  expect(game.stateFor(b).prep?.mine).toBe(false);
  vote();
  game.connection(b, true);
  step();
  expect(w.nextAt - room.tick).toBe(3 * TICK_HZ);
  expect(game.stateFor(id).prep).toEqual({ eligible: 1, ready: 1, mine: true });
  step(3 * TICK_HZ);
  w.toSpawn = 0;
  for (const z of game.zombies.values()) game.damage(z.id, z.health, room.tick);
  step();
  expect(w.phase).toBe('breather');
  game.voteReady(id, old, room.tick);
  step();
  expect(game.stateFor(id).prep?.ready).toBe(0);
  vote();
  step();
  expect(w.nextAt - room.tick).toBe(3 * TICK_HZ);
});

it('round-trips prep separately from client loading, and rejects malformed votes and tallies', () => {
  const { game, id } = start();
  const state = game.stateFor(id);
  expect(decode(encode(state))).toEqual(state);
  const ordinary = { ...state };
  delete ordinary.prep;
  expect(encode(state).byteLength - encode(ordinary).byteLength).toBe(2);
  const vote: PrepVote = { runId: 70000, nextAt: 100000, prep: true };
  const order = { type: MessageType.ZombieAction, ...vote } as const;
  for (const prep of [true, false]) expect(decode(encode({ ...order, prep }))).toEqual({ ...order, prep });
  const bad = new Uint8Array(encode(order));
  expect(() => decode(bad.slice(0, -1))).toThrow(ProtocolError);
  bad[3] = 2;
  expect(() => decode(bad)).toThrow(ProtocolError);
  expect(() => encode({ ...state, prep: { eligible: 1, ready: 1, mine: false } })).toThrow(ZombieCodecError);
});
