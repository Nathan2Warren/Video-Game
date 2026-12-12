import { afterEach, expect, it, vi } from 'vitest';
import { fetchZombieRuns, parseZombieRuns } from './zombie-leaderboard';

const run = { wave: 5, kills: 43, players: 2, names: ['Fisher', 'Guest1234'], finishedAt: 1797076800000 };

afterEach(() => vi.unstubAllGlobals());

it('keeps the first ten runs in rank order, including tied scores and repeat squads', () => {
  const runs = Array.from({ length: 11 }, (_, i) => ({ ...run, finishedAt: run.finishedAt + i }));
  expect(parseZombieRuns({ runs })).toEqual(runs.slice(0, 10));
  expect(parseZombieRuns({ runs: [] })).toEqual([]);
});

it('distinguishes bad responses from an empty leaderboard', () => {
  for (const bad of [null, {}, { runs: 1 }, { runs: [null] }]) expect(() => parseZombieRuns(bad)).toThrow();
  for (const bad of [{ names: [null] }, { wave: '5' }, { kills: -2 }, { players: 0 }, { finishedAt: Number.MAX_SAFE_INTEGER }]) {
    expect(() => parseZombieRuns({ runs: [{ ...run, ...bad }] })).toThrow();
  }
});

it('requests the selected server and cancels a pending read on exit', async () => {
  vi.stubGlobal('location', { search: '?server=https%3A%2F%2Fexample.org' });
  const get = vi.fn<(url: string, options: RequestInit) => Promise<Response>>().mockResolvedValueOnce(Response.json({ runs: [run] }));
  vi.stubGlobal('fetch', get);
  const controller = new AbortController();
  expect(await fetchZombieRuns(controller.signal)).toEqual([run]);
  const [url, init] = get.mock.calls[0]!;
  expect(url).toBe('https://example.org/api/zombies/leaderboard');
  expect(init.cache).toBe('no-store');
  get.mockImplementationOnce((_url, { signal }) => new Promise((_resolve, reject) => {
    signal!.addEventListener('abort', () => reject(signal!.reason as Error), { once: true });
  }));
  const pending = fetchZombieRuns(controller.signal);
  controller.abort();
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  get.mockResolvedValueOnce(new Response(null, { status: 503 }));
  await expect(fetchZombieRuns(new AbortController().signal)).rejects.toThrow();
});
