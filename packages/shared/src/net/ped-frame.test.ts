import { describe, expect, it } from 'vitest';
import { TICK_HZ } from '../constants';
import { createMessageDecoder, decode, encode, MAX_PEDS_PER_SNAPSHOT, MessageType, PedFrame, ProtocolError, type PedSnapshot, type SnapshotMessage } from './codec';

const ped = (id: number): PedSnapshot => ({ id, x: 1, y: 0, z: 2, yaw: 0, health: 40, running: false, down: false, look: 7 });
const send = (frame: PedFrame, lastTick?: number) => encode({
  type: MessageType.Snapshot, tick: frame.tick, ack: 0, players: [], vehicles: [], chunks: [], shots: [], blasts: [],
  peds: frame.forRecipient(lastTick), drops: [{ id: 9, x: 10, y: 11, z: 12 }],
});

describe('pedestrian snapshots', () => {
  it('compares quantized records and reconstructs whole independent lists with variable infected heights', () => {
    const read = createMessageDecoder();
    const people = [ped(2001), { ...ped(5000), serverHeight: true, y: 2.45, bite: true }, ped(8)];
    const first = new PedFrame(2, people);
    const prior = read(send(first)) as SnapshotMessage;
    prior.peds[0]!.y = 7; // The renderer may sample a local ground height.
    people[1]!.y += 0.001;
    people[2]!.yaw += 0.000001;
    const still = new PedFrame(4, people, first);
    expect(send(still, 2).byteLength).toBe(send(new PedFrame(4, [])).byteLength);
    const idle = read(send(still, 2)) as SnapshotMessage;
    expect(idle).toEqual(decode(send(still)));

    // Drop a height in the middle, add one to the next record, and preserve the trailing cash drop.
    people[1] = { ...ped(5000), down: true, health: 0 };
    people[2] = { ...ped(8), serverHeight: true, y: -1.5, crawl: true, running: true };
    const changed = new PedFrame(6, people, still);
    expect(send(changed, 4).byteLength).toBe(send(changed).byteLength - 15);
    expect(read(send(changed, 4))).toEqual(decode(send(changed)));
    expect(idle.peds[1]).toMatchObject({ y: 2.45, bite: true, health: 40 });
  });

  it('sends a complete ordered list on visibility changes, replacement, reordering and disappearance', () => {
    let previous = new PedFrame(2, [ped(1), ped(2)]);
    for (const ids of [[1], [1, 2], [1, 258], [258, 1], [], [1]]) {
      const frame = new PedFrame(previous.tick + 2, ids.map(ped), previous);
      const received = decode(send(frame, previous.tick)) as SnapshotMessage;
      expect(received.peds.map((p) => p.id)).toEqual(ids);
      previous = frame;
    }
  });

  it('refreshes after skips, new sockets and a second, refusing deltas without their baseline', () => {
    const people = Array.from({ length: MAX_PEDS_PER_SNAPSHOT }, (_, i) => ped(i + 1));
    const first = new PedFrame(1, people);
    const second = new PedFrame(3, people, first);
    const third = new PedFrame(5, people, second);
    const read = createMessageDecoder();
    read(send(first));
    expect(() => decode(send(second, 1))).toThrow(ProtocolError);
    expect(() => read(send(third, 3))).toThrow(ProtocolError);
    expect(read(send(third, 1))).toEqual(decode(send(third)));
    const refresh = new PedFrame(1 + TICK_HZ, people, third);
    expect(send(refresh, 5)).toEqual(send(refresh));
    expect(() => new PedFrame(10, [...people, ped(999)])).toThrow(ProtocolError);
  });
});
