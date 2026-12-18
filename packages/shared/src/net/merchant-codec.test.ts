import { describe, expect, it } from 'vitest';
import { MERCHANT_SITES, MERCHANT_SLOTS } from '../zombies/merchant';
import { decode, encode, MessageType, ProtocolError } from './codec';
import { ZombieCodecError, type ZombieStateMessage } from './zombie-codec';

const idle: ZombieStateMessage = {
  type: MessageType.ZombieState, revision: 0, phase: 'idle', wave: 0, left: 0, nextAt: 0, kills: 0, joined: false, board: [], scrap: 0,
  squad: { runId: 0, purchases: 0, guard: 0, recovery: 0, salvage: 0, injured: false, shelterUsed: false, shelterUntil: 0,
    searched: 0, upgraded: 0, channel: null },
  points: 0, myKills: 0, armor: 0, reserve: [], roll: { weapon: -1, at: 0 }, notice: 0, noticeSeq: 0,
};
const wave = { ...idle, phase: 'wave' as const, wave: 5, squad: { ...idle.squad, runId: 70001 } };
const merchant = { site: MERCHANT_SITES.length - 1, visit: 5, sold: 0b1011 };
const order = { type: MessageType.ZombieAction, merchant: 3, runId: 70001, purchases: 0, visit: 5, confirmed: true } as const;

describe('merchant wire format', () => {
  it('adds bytes only while parked and keeps the visit through the breather and second wave', () => {
    expect(encode(idle).byteLength).toBe(52);
    expect(decode(encode(wave))).toEqual(wave);
    const state = { ...wave, board: [{ wave: 7, kills: 134, players: 2 }], reserve: [{ weapon: 1, rounds: 14 }] };
    const parked = { ...state, merchant };
    expect(encode(parked).byteLength).toBe(encode(state).byteLength + 6);
    for (const update of [parked, { ...parked, phase: 'breather' as const },
      { ...parked, wave: 6, merchant: { ...merchant, sold: 15 } }]) expect(decode(encode(update))).toEqual(update);
  });

  it('recovers both merchant waves after the regular wave byte saturates', () => {
    for (const visit of [255, 260, 70000]) for (const current of [visit, visit + 1]) {
      const late = { ...wave, wave: current, merchant: { ...merchant, visit } };
      const bytes = new Uint8Array(encode(late));
      expect(bytes[3]).toBe(255);
      expect(decode(bytes)).toEqual(late);
    }
    expect(decode(encode({ ...wave, wave: 260 }))).toEqual({ ...wave, wave: 255 });
  });

  it('rejects invalid sites, sold flags, visits and truncated states', () => {
    const parked = { ...wave, merchant };
    for (const bad of [{ site: -1 }, { site: 1.5 }, { sold: -1 }, { sold: 16 }, { visit: 0 }, { visit: 10 }]) {
      expect(() => encode({ ...wave, merchant: { ...merchant, ...bad } })).toThrow(ZombieCodecError);
    }
    expect(() => encode({ ...parked, phase: 'breather', wave: 6 })).toThrow(ZombieCodecError);
    const bytes = new Uint8Array(encode(parked));
    // Header, room, squad (no hold), board count, then site / sold / visit.
    const start = 2 + 15 + 15 + 1;
    for (const [offset, value] of [[0, MERCHANT_SITES.length], [0, 128 | merchant.site], [1, 16], [5, 6]] as const) {
      const bad = bytes.slice();
      bad[start + offset] = value;
      expect(() => decode(bad)).toThrow(ProtocolError);
    }
    expect(() => decode(bytes.slice(0, start + 5))).toThrow(ProtocolError);
    expect(() => decode(bytes.slice(0, -1))).toThrow(ProtocolError);
  });

  it('preserves the slot, confirmation and full unsigned quote counters', () => {
    for (const request of [order, { ...order, merchant: 0, confirmed: false, purchases: 0xffffffff, visit: 0xffffffff }]) {
      expect(decode(encode(request))).toEqual(request);
    }
  });

  it('rejects malformed orders before integer conversions can wrap them', () => {
    for (const bad of [{ merchant: -1 }, { merchant: MERCHANT_SLOTS }, { merchant: 0.5 }, { runId: 0 }, { runId: -1 },
      { purchases: 2 ** 32 }, { visit: 0 }, { visit: 6 }, { visit: 2 ** 32 + 4 }]) {
      expect(() => encode({ ...order, ...bad })).toThrow(ZombieCodecError);
    }
    const bytes = new Uint8Array(encode(order));
    expect(() => decode(bytes.slice(0, -1))).toThrow(ProtocolError);
    expect(() => decode(new Uint8Array([...bytes, 0]))).toThrow(ProtocolError);
    for (const [offset, value, size] of [[3, 128 | MERCHANT_SLOTS, 1], [4, 0, 4], [12, 0, 4], [15, 6, 1]] as const) {
      const bad = bytes.slice();
      bad.fill(value, offset, offset + size);
      expect(() => decode(bad)).toThrow(ProtocolError);
    }
  });
});
