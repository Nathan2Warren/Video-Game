import { expect, it } from 'vitest';
import { TICK_HZ } from '../constants';
import { POWER_KINDS, POWER_LIFETIME, POWER_LIMIT, POWER_TICKS, type PowerState } from '../zombies/powerups';
import { decode, encode, MessageType, ProtocolError } from './codec';
import type { ZombieStateMessage } from './zombie-codec';

const state: ZombieStateMessage = {
  type: MessageType.ZombieState, revision: 23, phase: 'wave', wave: 3, left: 96, nextAt: 0, kills: 120, joined: true,
  board: [], scrap: 120, squad: { runId: 1, purchases: 0, searched: 0, upgraded: 0, channel: null,
    guard: 0, recovery: 0, salvage: 0, injured: false, shelterUsed: false, shelterUntil: 0 },
  points: 200, myKills: 20, armor: 0, reserve: [], roll: { weapon: -1, at: 0 }, notice: 0, noticeSeq: 0,
};

const powers: PowerState = {
  pickups: POWER_KINDS.slice(0, POWER_LIMIT).map((kind, i) =>
    ({ id: i + 70000, kind, x: 15.25 + i, y: 3.5, z: -210.25, expiresAt: 400000 + POWER_LIFETIME })),
  effects: POWER_KINDS.filter(kind => POWER_TICKS[kind]).map(kind => ({ kind, until: 400000 + POWER_TICKS[kind] })),
  last: { id: 69999, kind: 'nuke', until: 400090 },
};

it('keeps each pickup lifetime and active effect deadline on the server clock', () => {
  expect(POWER_LIFETIME).toBe(15 * TICK_HZ);
  expect(POWER_KINDS.map(kind => POWER_TICKS[kind] / TICK_HZ)).toEqual([30, 20, 15, 0, 0, 20, 0]);
  const packet = encode({ ...state, powers });
  expect(packet.byteLength - encode(state).byteLength).toBe(114);
  expect(decode(packet)).toEqual({ ...state, powers });
  expect(decode(encode(state))).toEqual(state);
  for (const kind of POWER_KINDS) {
    const notice = { ...state, powers: { pickups: [], effects: [], last: { id: 5, kind, until: 400120 } } };
    expect(decode(encode(notice))).toEqual(notice);
  }
});

it('keeps power-ups separate from crossing, supply drop, trail and care data', () => {
  const room: ZombieStateMessage = { ...state, powers,
    crossing: { job: 'riding', route: 'south', leader: 7, van: true, seat: 1, booth: true,
      delayed: false, roadblock: 22, impact: 500, action: 'leave', endsAt: 510,
      members: [{ id: 7, vote: true, inside: true, away: false, patient: false }] },
    drop: { site: 1, landsAt: 400050, landed: false, rerouted: false, opened: false },
    trail: { kind: 'rise', x: 30.5, z: -240, until: 400300 },
    care: { infection: 55, terminalAt: 401000, used: false, protectedUntil: 0, backup: false, patients: [], holds: [] },
  };
  const packet = new Uint8Array(encode(room));
  expect(decode(packet)).toEqual(room);
  for (let end = 0; end < packet.length; end++) expect(() => decode(packet.subarray(0, end))).toThrow(ProtocolError);
  expect(() => decode(new Uint8Array([...packet, 1]))).toThrow(ProtocolError);
});

it('rejects overfull, duplicate and invalid power-ups in both directions', () => {
  const pack = (patch: Partial<PowerState>) => encode({ ...state, powers: { ...powers, ...patch } });
  const first = powers.pickups[0]!;
  expect(() => pack({ pickups: [...powers.pickups, { ...first, id: 6 }] })).toThrow();
  expect(() => pack({ pickups: [first, first] })).toThrow();
  expect(() => pack({ pickups: [{ ...first, id: 0 }] })).toThrow();
  expect(() => pack({ pickups: [{ ...first, y: Infinity }] })).toThrow();
  expect(() => pack({ pickups: [{ ...first, expiresAt: 2 ** 32 }] })).toThrow();
  expect(() => pack({ effects: [powers.effects[0]!, powers.effects[0]!] })).toThrow();
  expect(() => pack({ effects: [{ kind: 'max', until: 30 }] })).toThrow();
  expect(() => pack({ last: { id: 2, kind: 'max', until: -1 } })).toThrow();

  const packet = new Uint8Array(pack({}));
  const start = encode(state).byteLength;
  for (const index of [start, start + 1, start + 1 + 21 * POWER_LIMIT, packet.length - 9]) {
    const invalid = packet.slice();
    invalid[index] = 255;
    expect(() => decode(invalid)).toThrow(ProtocolError);
  }
  const invalid = packet.slice();
  new DataView(invalid.buffer).setFloat32(start + 6, NaN);
  expect(() => decode(invalid)).toThrow(ProtocolError);
});
