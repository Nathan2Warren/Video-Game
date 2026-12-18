import { expect, it } from 'vitest';
import { chatTeam } from './chat';

it('keeps opposing sides, other courts and spectators out of team chat', () => {
  const room = {
    mode: 'free' as const,
    basketball: { sideOf: (id: number) => [0, 0, 1][id] ?? -1 },
    volleyball: { slotOf: (id: number) => id - 3 },
  };
  expect(chatTeam(room, 0)).toBe(chatTeam(room, 1));
  expect(chatTeam(room, 0)).not.toBe(chatTeam(room, 2));
  expect(chatTeam(room, 0)).not.toBe(chatTeam(room, 3));
  expect(chatTeam(room, 3)).toBe(chatTeam(room, 4));
  expect(chatTeam(room, 3)).not.toBe(chatTeam(room, 5));
  expect(chatTeam(room, -1)).toBeUndefined();
});
