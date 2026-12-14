import { describe, expect, it } from 'vitest';
import { decode, encode, MessageType, ProtocolError } from './codec';
import { BARRICADE_HP, BARRICADE_LIMIT } from '../zombies/barricades';

describe('Survival barricade event', () => {
  const panel = { id: 4, x: 37, y: 0.5, z: -12, yaw: 0.125, hp: BARRICADE_HP };
  const type = MessageType.Barricades;

  it('round-trips a full room and the same event clears the last panel', () => {
    const panels = Array.from({ length: BARRICADE_LIMIT }, (_, i) => ({ ...panel, id: i + 1, hp: BARRICADE_HP - i }));
    expect(decode(encode({ type, panels }))).toEqual({ type, panels });
    expect(decode(encode({ type, panels: [] }))).toEqual({ type, panels: [] });
    expect(() => encode({ type, panels: [...panels, panel] })).toThrow();
  });

  it('carries an open door and permanent board hit flag but rejects flags on the wrong mount', () => {
    const panels = [{ ...panel, socket: 1, hp: 150, open: true }, { ...panel, id: 5, socket: 2, hp: 90, hit: true }];
    expect(decode(encode({ type, panels }))).toEqual({ type, panels });
    expect(() => decode(encode({ type, panels: [{ ...panels[0]!, hit: true }] }))).toThrow(ProtocolError);
  });

  it('preserves repair intent alongside the quote, refusing a truncated or padded order', () => {
    for (const repairId of [0, 1, 65535]) {
      const order = { type: MessageType.ZombieAction, runId: 39, purchases: 278, supply: 'build', repairId } as const;
      const bytes = encode(order);
      expect(decode(bytes)).toEqual(order);
      expect(() => decode(bytes.slice(0, -1))).toThrow(ProtocolError);
      expect(() => decode(new Uint8Array([...new Uint8Array(bytes), 1]))).toThrow(ProtocolError);
    }
  });

  it('rejects malformed rows, counts and repeated ids', () => {
    const bytes = encode({ type, panels: [panel] });
    for (let n = 0; n < bytes.byteLength; n++) expect(() => decode(bytes.slice(0, n))).toThrow(ProtocolError);
    for (const bad of [{ id: 0 }, { x: NaN }, { yaw: Infinity }, { hp: 0 }, { hp: BARRICADE_HP + 1 }]) {
      expect(() => decode(encode({ type, panels: [{ ...panel, ...bad }] }))).toThrow(ProtocolError);
    }
    expect(() => decode(encode({ type, panels: [panel, panel] }))).toThrow(ProtocolError);
    new DataView(bytes).setUint8(2, BARRICADE_LIMIT + 1);
    expect(() => decode(bytes)).toThrow(ProtocolError);
  });
});
