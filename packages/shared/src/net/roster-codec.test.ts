import { expect, it } from 'vitest';
import { decode, encode, MessageType, ProtocolError } from './codec';
import type { RosterMessage } from './roster-codec';

const guest = { id: 301, name: 'Guest3456', kills: 257, deaths: 260, points: 0, survivor: false };
const room: RosterMessage = {
  type: MessageType.Roster,
  players: [guest, { id: 5, name: 'A_2', kills: 0, deaths: 0, points: 125000, survivor: true, pingMs: 275 }],
};

it('round trips both session and co-op rows without affecting snapshots', () => {
  expect(decode(encode(room))).toEqual(room);
  expect(decode(encode({ type: MessageType.Roster, players: [] }))).toEqual({ type: MessageType.Roster, players: [] });
});

it('keeps a zero-millisecond reading distinct from a missing measurement', () => {
  const rows: RosterMessage = { type: MessageType.Roster, players: [{ ...guest, pingMs: 0 }, { ...guest, id: 302 }] };
  expect(decode(encode(rows))).toStrictEqual(rows);
});

it('bounds name lengths and rejects incomplete rows', () => {
  expect(decode(encode({ type: MessageType.Roster, players: [{ ...guest, name: '0123456789abcdefgh' }] })))
    .toMatchObject({ players: [{ name: '0123456789abcdef' }] });
  const bytes = encode(room);
  for (let end = 0; end < bytes.byteLength; end++) expect(() => decode(bytes.slice(0, end))).toThrow(ProtocolError);
});
