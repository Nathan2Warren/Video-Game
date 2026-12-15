import { expect, it } from 'vitest';
import { decode, encode, MessageType, ProtocolError } from './codec';
import type { GunGameMessage } from './gun-game-codec';

it('round-trips each Gun Game phase and rejects truncated or impossible state', () => {
  for (const phase of ['waiting', 'countdown', 'live', 'paused', 'results'] as const) {
    const m: GunGameMessage = { type: MessageType.GunGame, phase, round: 3, revision: 9, tick: 450, left: 60, pause: 500, live: 1000,
      outcome: phase === 'results' ? 'win' : 'none',
      rows: [{ id: 4, name: 'Jo', stage: 9, away: false, winner: phase === 'results', shield: 0, respawn: 0, setback: 0, kills: 9, deaths: 3 }] };
    const bytes = encode(m);
    expect(decode(bytes)).toEqual(m);
    expect(() => decode(bytes.slice(0, -1))).toThrow(ProtocolError);
    m.rows[0]!.stage = 10;
    expect(() => decode(encode(m))).toThrow(ProtocolError);
  }
});
