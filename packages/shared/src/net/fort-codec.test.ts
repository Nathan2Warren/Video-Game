import { describe, expect, it } from 'vitest';
import { PROTOCOL_VERSION } from '../constants';
import { GEAR_CAP, GEAR_KINDS, GEAR_LIMIT, GEAR_USES, isPanelGear, PACKABLE, type FieldGear, type GearKind } from '../zombies/fortifications';
import { decode, encode, MessageType, ProtocolError } from './codec';
import type { ZombieStateMessage } from './zombie-codec';

const state: ZombieStateMessage = {
  type: MessageType.ZombieState, revision: 42, phase: 'wave', wave: 3, left: 12, nextAt: 0, kills: 33, joined: true, board: [], scrap: 60,
  squad: { searched: 1, upgraded: 0, channel: null, runId: 5, purchases: 2, guard: 0, recovery: 0, salvage: 1, injured: false, shelterUsed: false, shelterUntil: 0 },
  points: 12, myKills: 4, armor: 0, reserve: [], roll: { weapon: -1, at: 0 }, notice: 0, noticeSeq: 0,
};
const fort = { power: [0, 4, 0], missing: 0, cars: [] };
const item = (kind: GearKind, id = 1): FieldGear => ({
  id, owner: 255, kind, remaining: GEAR_USES[kind], packed: false, panel: isPanelGear(kind) ? 65535 : 0,
  x: -30.5, y: 1.25, z: 1024, yaw: Math.fround(-Math.PI / 3),
});
const packet = (...gear: FieldGear[]) => new Uint8Array(encode({ ...state, fort: { ...fort, gear } }));

describe('Survival fort equipment', () => {
  it('keeps empty forts byte-for-byte unchanged and carries compact or full-width ids', () => {
    const empty = new Uint8Array(encode({ ...state, fort }));
    expect(packet()).toEqual(empty);
    expect(decode(empty)).toStrictEqual({ ...state, fort });
    expect(empty.length - encode(state).byteLength).toBe(10);
    expect(packet(item('spotlight', 255))).toHaveLength(empty.length + 20);
    expect(packet(item('electric'))).toHaveLength(empty.length + 22);
    expect(packet(item('turret', 256))).toHaveLength(empty.length + 26);
    const previous = packet(item('remote'));
    previous[0] = PROTOCOL_VERSION - 1;
    expect(() => decode(previous)).toThrow(ProtocolError);
  });

  it('round-trips a full kit alongside car quotes, installed upgrades and pending orders', () => {
    const gear = GEAR_KINDS.slice(0, GEAR_LIMIT - 4).map((kind, i) => ({ ...item(kind, i + 1), packed: PACKABLE.includes(kind) }));
    gear.push({ ...item('turret', 0xffffffff), remaining: 1 }, { ...item('wire', 51), owner: 0xffffffff },
      item('remote', 52), item('ammoBox', 53));
    expect(gear).toHaveLength(GEAR_LIMIT);
    const full: ZombieStateMessage = { ...state,
      fort: { ...fort, gear, offer: { id: 1, generation: 55, health: 100 }, cars: [{ id: 1, guard: 23, buffer: -1 }] },
      care: { protectedUntil: 0, patients: [],
        holds: [{ action: 'deploy', player: 255, target: 2, endsAt: 1000 }] },
    };
    expect(decode(encode(full))).toStrictEqual(full);
    expect(() => packet(...gear, item('wire', 54))).toThrow();
  });

  it('round-trips every kit and disallows multiple attachments on one panel', () => {
    for (const kind of GEAR_KINDS) {
      expect(decode(packet(item(kind)))).toMatchObject({ fort: { gear: [item(kind)] } });
    }
    expect(() => packet(item('electric'), item('spikeWall', 2))).toThrow();
    expect(() => packet({ ...item('shockBars'), panel: 0 })).toThrow();
  });

  it('requires a target and generation for equipment orders, including renewals', () => {
    for (const care of [...GEAR_KINDS, 'pack', 'deploy', 'resupply', 'detonate'] as const) {
      const order = { type: MessageType.ZombieAction, care, target: 70000, generation: 123, runId: 5, purchases: 2, renew: true };
      expect(decode(encode(order))).toEqual(order);
      expect(() => encode({ ...order, target: 0 })).toThrow();
      expect(() => encode({ ...order, generation: 0 })).toThrow();
    }
  });

  it('rejects invalid values before numeric narrowing or an invalid panel can be hidden', () => {
    const turret = item('turret');
    for (const change of [{ panel: 2 }, { remaining: 1.5 }, { remaining: 256 }, { owner: 2 ** 32 }, { id: -1 }, { y: 1e90 }]) {
      expect(() => packet({ ...turret, ...change })).toThrow();
    }
    expect(() => packet({ ...item('electric'), panel: 65536 })).toThrow();
    expect(() => packet(item('electric'), item('electric', 2))).toThrow();
    expect(() => packet(...Array.from({ length: GEAR_CAP.turret + 1 }, (_, i) => item('turret', i + 1)))).toThrow();
  });

  it('rejects short, overlong and malformed rows and noncanonical id widths on the wire', () => {
    const bytes = packet(item('electric'), item('turret', 2), item('remote', 256));
    const start = packet().length;
    for (let n = start; n < bytes.length; n++) expect(() => decode(bytes.subarray(0, n))).toThrow(ProtocolError);
    expect(() => decode(new Uint8Array([...bytes, 0]))).toThrow(ProtocolError);
    // First compact row starts with kind, charges, id, owner, then four floats and the panel.
    for (const [offset, value] of [
      [-1, (GEAR_LIMIT + 1) << 1], [0, GEAR_KINDS.length], [0, 128], [1, 0], [1, 9], [2, 0], [3, 0],
      [22 + 2, 1], // Duplicate id in the second row.
      [42 + 1, 1], // Remote charges have no counter.
    ] as const) {
      const bad = bytes.slice();
      bad[start + offset] = value;
      expect(() => decode(bad)).toThrow(ProtocolError);
    }
    const nan = bytes.slice();
    new DataView(nan.buffer).setFloat32(start + 4, NaN);
    expect(() => decode(nan)).toThrow(ProtocolError);
    expect(() => decode(bytes.slice().fill(0, start + 20, start + 22))).toThrow(ProtocolError);
    const wide = bytes.slice();
    new DataView(wide.buffer).setUint32(start + 42 + 2, 3);
    expect(() => decode(wide)).toThrow(ProtocolError);
  });
});
