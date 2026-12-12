import { describe, expect, it } from 'vitest';
import { TICK_HZ } from '../constants';
import { createMessageDecoder, decode, encode, MessageType, ProtocolError, VehicleFrame, type SnapshotMessage, type VehicleSnapshot } from './codec';

const car = (id: number): VehicleSnapshot => ({
  id, x: 1, y: 0, z: 2, yaw: 0, speed: 0, lateral: 0, spin: 0, steer: 0, pitch: 0, pitchRate: 0, roll: 0,
  rollRate: 0, driver: 0, shift: 0, health: 250, wrecked: false, occupant: 0, police: false, siren: false, fuel: 100,
});
const snapshot = (tick: number): Omit<SnapshotMessage, 'vehicles'> => ({ type: MessageType.Snapshot, tick, ack: tick + 1, players: [], chunks: [1000 + tick], shots: [], blasts: [], peds: [] });
const send = (frame: VehicleFrame, lastTick?: number) => encode({ ...snapshot(frame.tick), vehicles: frame.forRecipient(lastTick) });

describe('vehicle snapshots', () => {
  it('sends only changed wire records and keeps prediction and server mutations out of prior frames', () => {
    const read = createMessageDecoder();
    const dents = [1, 2, 3, 4, 5];
    const vehicles = [car(2), { ...car(7), dents }, car(3), car(8)];
    const first = new VehicleFrame(2, vehicles);
    const prior = read(send(first)) as SnapshotMessage;
    prior.vehicles[0]!.x = 99;
    prior.vehicles[1]!.dents![0] = 77;
    vehicles[0]!.speed = 0.001; // Below wire precision.
    const idle = new VehicleFrame(4, vehicles, first);
    expect(send(idle, 2).byteLength).toBe(encode({ ...snapshot(4), vehicles: [] }).byteLength);
    const parked = read(send(idle, 2)) as SnapshotMessage;
    expect(parked.vehicles).toEqual((decode(send(idle)) as SnapshotMessage).vehicles);

    dents[0] = 200;
    vehicles[3]!.driver = 42;
    vehicles[3]!.vy = 3.5;
    const moving = new VehicleFrame(6, vehicles, idle);
    const delta = send(moving, 4);
    expect(delta.byteLength).toBeLessThan(send(moving).byteLength);
    expect(read(delta)).toEqual(decode(send(moving)));
    expect(parked.vehicles[1]!.dents![0]).toBe(1);

    // A repair clears a variable-length field in the middle of the list.
    vehicles[1] = car(7);
    vehicles[3]!.x++;
    const repaired = new VehicleFrame(8, vehicles, moving);
    expect(read(send(repaired, 6))).toEqual(decode(send(repaired)));
  });

  it('refreshes after skipped sends and once per second, and rejects a missing or stale baseline', () => {
    const vehicles = [car(1), car(2)];
    const first = new VehicleFrame(1, vehicles);
    const second = new VehicleFrame(3, vehicles, first);
    const third = new VehicleFrame(5, vehicles, second);
    const read = createMessageDecoder();
    read(send(first));
    expect(() => decode(send(second, 1))).toThrow(ProtocolError);
    expect(() => read(send(third, 3))).toThrow(ProtocolError);
    expect(read(send(third, 1))).toEqual(decode(send(third)));
    const refresh = new VehicleFrame(1 + TICK_HZ, vehicles, third);
    expect(send(refresh, 5)).toEqual(send(refresh));
  });

  it('replaces the full ordered roster on removals, additions, substitutions and reordering', () => {
    let previous = new VehicleFrame(1, [car(1), car(2), car(3)]);
    for (const ids of [[1, 3], [1, 3, 4], [1, 3, 7], [3, 1, 7], []]) {
      const frame = new VehicleFrame(previous.tick + 2, ids.map(car), previous);
      const received = decode(send(frame, previous.tick)) as SnapshotMessage;
      expect(received.vehicles.map((v) => v.id)).toEqual(ids);
      previous = frame;
    }
  });
});
