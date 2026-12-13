import { describe, expect, it } from 'vitest';
import { decode, encode, MessageType, ProtocolError } from './codec';
import { ferryBoarding, FERRY_DOCKS } from '../world/ferries';

describe('water taxi routes', () => {
  it('round-trips eight single-rider events in eight bytes including the header', () => {
    let routes = 0;
    for (const [from, dock] of FERRY_DOCKS.entries()) for (const spot of dock.boarding) {
      const to = FERRY_DOCKS.findIndex((d) => d.id === spot.to);
      const msg = { type: MessageType.FerryTrip, from, to, arriveTick: 0xffff_fffe } as const;
      const bytes = encode(msg);
      expect(bytes.byteLength).toBe(8);
      expect(decode(bytes)).toEqual(msg);
      routes++;
    }
    expect(routes).toBe(8);
    expect(Object.values(MessageType).filter((v) => v === MessageType.FerryTrip)).toHaveLength(1);
  });

  it('rejects bad indices, same-side routes and malformed lengths', () => {
    const bytes = new Uint8Array(encode({ type: MessageType.FerryTrip, from: 0, to: 2, arriveTick: 20 }));
    for (let i = 0; i < bytes.length; i++) expect(() => decode(bytes.subarray(0, i))).toThrow(ProtocolError);
    expect(() => decode(new Uint8Array([...bytes, 1]))).toThrow(ProtocolError);
    for (const route of [[0, 0], [0, 1], [2, 3], [255, 1], [2, 255]]) {
      bytes.set(route, 2);
      expect(() => decode(bytes)).toThrow(ProtocolError);
    }
  });

  it('shares both prompts and deck checks across all four docks', () => {
    for (const dock of FERRY_DOCKS) {
      expect(dock.boarding.map((s) => s.label)).toEqual(dock.zone
        ? ['Ferry to Isla Larga', 'Ferry to the city']
        : ['Ferry to Miami Beach', 'Ferry to Downtown Miami']);
      expect(ferryBoarding({ ...dock.arrival, y: 0 })).toBeNull();
      for (const spot of dock.boarding) {
        expect(ferryBoarding({ ...spot, x: spot.x + 2, y: 0 })).toEqual({ dock, spot });
        expect(ferryBoarding({ ...spot, x: spot.x + 2.01, y: 0 })).toBeNull();
        expect(ferryBoarding({ ...spot, y: 1 })).toBeNull();
      }
    }
  });
});
