import { expect, it } from 'vitest';
import { rankPlayers } from './room-standings';

it('ranks by kills, fewer deaths then id; joins health by id without mutating the roster', () => {
  const player = { id: 8, name: 'Guest8888', kills: 4, deaths: 0, points: 0, survivor: false };
  const rows = [player, { ...player, id: 7, deaths: 2, pingMs: 26 }, { ...player, id: 3, pingMs: 158 }, { ...player, id: 4, kills: 1, deaths: 3 }];
  const board = rankPlayers(rows, [{ id: 3, health: 88 }, { id: 8, health: 0 }], 8, 'free');
  expect(board.map((p) => p.id)).toEqual([3, 8, 7, 4]);
  expect(board.map((p) => p.pingMs)).toEqual([158, undefined, 26, undefined]);
  expect(board.map((p) => p.hp)).toEqual([88, 0, undefined, undefined]);
  expect(board.filter((p) => p.self)).toEqual([expect.objectContaining({ id: 8, ratio: '4.00', difference: 4 })]);
  expect(board.at(-1)).toMatchObject({ ratio: '0.33', difference: -2 });
  expect(rows.map((p) => p.id)).toEqual([8, 7, 3, 4]);
});

it('shows eliminated players as out after a respawn outside the run', () => {
  const player = { id: 2, name: 'Guest1234', kills: 1, deaths: 0, points: 40, survivor: false };
  const rows = [player, { ...player, id: 3, survivor: true }];
  const health = [{ id: 2, health: 100 }, { id: 3, health: 87 }];
  expect(rankPlayers(rows, health, 3, 'zombies').map((p) => p.hp)).toEqual([0, 87]);
  expect(rankPlayers(rows, health, 3, 'military').map((p) => p.hp)).toEqual([100, 87]);
});
