import { expect, it } from 'vitest';
import { watchTarget } from './zombie-spectator';

it('cycles connected survivors, sticks by id on a reorder and switches on death or departure', () => {
  const a = { id: 1, health: 100 }, b = { id: 2, health: 35 };
  const roster = new Map([[1, 'A'], [2, 'B']]);
  const peers = [{ id: 3, health: 100 }, a, b];
  expect(watchTarget(peers, roster, 0, 0)).toBe(a);
  expect(watchTarget(peers, roster, 1, -1)).toBe(b);
  expect(watchTarget(peers, roster, 2, 1)).toBe(a);
  expect(watchTarget([b, a], roster, 1, 0)).toBe(a);
  a.health = 0;
  expect(watchTarget(peers, roster, 1, 0)).toBe(b);
  roster.delete(2);
  expect(watchTarget(peers, roster, 2, 0)).toBeUndefined();
});
