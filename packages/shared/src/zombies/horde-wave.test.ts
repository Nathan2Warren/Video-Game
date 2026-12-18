import { expect, it } from 'vitest';
import { hordeWave, ZombieWaves } from './rules';

it('spaces waves by three to seven rounds across runs and reconnects', () => {
  const first = new Set<number>();
  for (let run = 1; run <= 20; run++) {
    let last = 0;
    for (let wave = 1; wave <= 100; wave++) {
      if (hordeWave(wave, run)) {
        expect(wave - last).toBeGreaterThanOrEqual(3);
        if (!last) first.add(wave);
        last = wave;
      }
      expect(wave - last).toBeLessThan(7);
    }
  }
  expect(first.size).toBeGreaterThan(1);
});

it('bursts only once, counts the arrivals toward the quota and retries a failed placement', () => {
  const w = new ZombieWaves();
  w.start(0, 1);
  while (!hordeWave(w.wave, w.runId)) w.wave++;
  const count = w.beginTick(w.nextAt, 0, 1, 1);
  expect(count).toBe(w.releaseLimit);
  w.toSpawn += count;
  expect(w.beginTick(w.nextAt, 0, 1, 1)).toBe(count);
  expect(w.toSpawn).toBe(w.quota - count);
  expect(w.beginTick(w.nextAt, count, 1, 1)).toBe(0);
  expect(w.beginTick(w.nextAt, 0, 1, 1)).toBeLessThan(count);
});
