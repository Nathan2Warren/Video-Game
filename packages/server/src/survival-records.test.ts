import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { FileSurvivalRecords, MemorySurvivalRecords, type SurvivalFinish } from './survival-records';

const run = (account: string | null, wave: number, kills: number, finishedAt: number): SurvivalFinish => ({
  accounts: [account], players: 1, wave, kills, finishedAt,
});

let dir: string;
afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
});

it('orders runs by wave, kills and finish time, keeping exact ties stable and snapshots independent', async () => {
  const records = new MemorySurvivalRecords((id) => id);
  const first = run('First', 4, 31, 1200);
  await records.save(first);
  await records.save(run('Second', 4, 31, 1200));
  await records.save(run('Earlier', 4, 31, 1100));
  await records.save(run('More kills', 4, 32, 1300));
  await records.save(run('Next wave', 5, 30, 1400));
  first.accounts.length = 0;
  (await records.top())[0]!.names.length = 0;
  expect((await records.top()).flatMap((r) => r.names)).toEqual(['Next wave', 'More kills', 'Earlier', 'First', 'Second']);
});

it('persists only the best ten simultaneous room finishes and loads them on restart', async () => {
  dir = await mkdtemp(join(tmpdir(), 'survival-'));
  const file = join(dir, 'scores', 'records.json');
  const records = new FileSurvivalRecords(file);
  expect(await records.top()).toEqual([]);
  const runs = Array.from({ length: 16 }, (_, i) => run(null, 3, 40 + i, 1000 + i));
  await Promise.all(runs.map((r) => records.save(r)));
  const expected = runs.slice(-10).reverse().map(({ wave, kills, players, finishedAt }) => ({
    wave, kills, players, finishedAt, names: ['Guest'],
  }));
  expect(await new FileSurvivalRecords(file).top()).toEqual(expected);
  expect(JSON.parse(await readFile(file, 'utf8'))).toEqual(expected);
  expect(await readdir(join(dir, 'scores'))).toEqual(['records.json']);
});

it('protects damaged records and accepts new finishes once the file is restored', async () => {
  dir = await mkdtemp(join(tmpdir(), 'survival-'));
  const file = join(dir, 'records.json');
  const records = new FileSurvivalRecords(file);
  const score = run('private-id', 3, 40, 1000);
  await writeFile(file, '[{}]');
  await expect(records.save(score)).rejects.toThrow('Invalid Zombie Survival records');
  expect(await readFile(file, 'utf8')).toBe('[{}]');
  await writeFile(file, '[]');
  await records.save(score);
  expect(await records.top()).toEqual([{ wave: 3, kills: 40, players: 1, finishedAt: 1000, names: ['Former player'] }]);
});
