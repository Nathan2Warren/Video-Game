import { describe, expect, it } from 'vitest';
import { Buttons, stepPlayer } from '../movement';
import { INFECTED_STRAINS, infectedInput, infectedStrain } from '../zombies/infected';
import { HORDE_CAP, zombiesInWave } from '../zombies/rules';
import { decode, encode, MessageType, ProtocolError, type InfectedStateMessage } from './codec';

describe('infected rotation and effects', () => {
  it('includes every role by wave six, keeps the first wave ordinary and schedules just one leader every fifth wave', () => {
    const seen = new Set<string>();
    for (let wave = 1; wave <= 100; wave++) {
      const horde = Array.from({ length: zombiesInWave(wave) }, (_, i) => infectedStrain(wave, i));
      if (wave <= 6) for (const strain of horde) seen.add(strain);
      if (wave === 1) expect(new Set(horde)).toEqual(new Set(['ordinary']));
      expect(horde.filter((s) => s === 'brute')).toHaveLength(wave % 5 ? 0 : 1);
      expect(horde.filter((s) => s === 'collector')).toHaveLength(wave % 6 ? 0 : 1);
    }
    expect(INFECTED_STRAINS).toHaveLength(18);
    expect(seen).toEqual(new Set(INFECTED_STRAINS));
  });

  const state: InfectedStateMessage = {
    type: MessageType.InfectedState,
    infected: INFECTED_STRAINS.slice(1).map((strain, i) => ({ strain, id: 0xea00 + i, victim: 5, aim: 1.25, until: 90, action: 'windup' })),
    zones: [{ kind: 'warning', x: -6.5, y: 0, z: 250.75, r: 2.3, start: 58, end: 90 }],
    marks: [{ id: 5, kind: 'bloom', end: 122 }],
  };

  it('round trips all one hundred simultaneous roles and rejects an oversized count on receipt', () => {
    const infected = Array.from({ length: HORDE_CAP }, (_, i) => ({ ...state.infected[0]!, id: 0xea00 + i }));
    const packet = new Uint8Array(encode({ ...state, infected }));
    expect(decode(packet)).toEqual({ ...state, infected });
    // Two header bytes, then the three counts. Add a complete role so the length is valid.
    const excess = new Uint8Array([...packet.slice(0, 5), ...packet.slice(5, 19), ...packet.slice(5)]);
    excess[2] = HORDE_CAP + 1;
    expect(() => decode(excess)).toThrow(ProtocolError);
  });

  it('round trips static roles, timed areas, player afflictions and a wipe', () => {
    expect(decode(encode(state))).toEqual(state);
    const clear: InfectedStateMessage = { type: MessageType.InfectedState, infected: [], zones: [], marks: [] };
    expect(decode(encode(clear))).toEqual(clear);
  });

  it('bounds each effect and rejects truncation, invalid ids, non-finite data and trailing bytes', () => {
    const raw = new Uint8Array(encode(state));
    for (let i = 0; i < raw.length; i++) expect(() => decode(raw.subarray(0, i))).toThrow(ProtocolError);
    expect(() => decode(new Uint8Array([...raw, 1]))).toThrow(ProtocolError);
    for (const index of [2, 3, 7, 8, 5 + state.infected.length * 14, raw.length - 5]) {
      const bad = raw.slice();
      bad[index] = 255;
      expect(() => decode(bad)).toThrow(ProtocolError);
    }
    expect(() => decode(encode({ ...state, zones: [{ ...state.zones[0]!, x: NaN }] }))).toThrow(ProtocolError);
    expect(() => encode({ ...state, infected: Array(HORDE_CAP + 1).fill(state.infected[0]) })).toThrow();
  });

  it('a hold preserves aim and actions but movement follows a fixed world direction at any camera yaw', () => {
    const base = state.infected[0]!;
    for (const yaw of [0, Math.PI / 2, -2.4]) {
      const input = { seq: 1, yaw, moveX: 1, moveZ: 0, buttons: Buttons.Fire | Buttons.Jump, pitch: 0.1 };
      const held = infectedInput(input, { ...base, action: 'pull', aim: Math.PI / 2 }, 80);
      expect(held).toMatchObject({ yaw, pitch: 0.1, buttons: Buttons.Fire });
      const p = stepPlayer({ x: 0, y: 0, z: 0, vx: 0, vz: 0, yaw }, held, 1 / 30);
      expect(p.vx).toBeLessThan(0);
      expect(p.vz).toBeCloseTo(0);
      expect(infectedInput(input, { ...base, action: 'pin' }, 80)).toMatchObject({ moveX: 0, moveZ: 0 });
      expect(infectedInput(input, { ...base, action: 'carry' }, 90)).toBe(input);
      expect(infectedInput(input, base, 80)).toBe(input);
    }
  });
});
