import { expect, it } from 'vitest';
import { infectedStrain } from './infected';
import { bruteWave, hordeWave, zombieRoundEvent, ZombieWaves, zombiesInWave } from './rules';

it('rotates all six events without replacing hordes, leaders, ferry objectives or the storm', () => {
  const openings = new Set<string>();
  for (let run = 1; run <= 32; run++) {
    const rotation: string[] = [];
    let last = 0;
    for (let wave = 1; wave <= 255; wave++) {
      const event = zombieRoundEvent(wave, run);
      if (wave <= 8) expect(zombieRoundEvent(wave, run, true)).toBeNull();
      if (!event) continue;
      expect(wave - last).toBeGreaterThanOrEqual(2);
      expect(wave <= 3 || wave >= 9).toBe(true);
      expect(hordeWave(wave, run) || bruteWave(wave)).toBe(false);
      if (!last) {
        expect(wave).toBeLessThanOrEqual(3);
        expect(event).not.toBe('boss');
        openings.add(event);
      }
      last = wave;
      rotation.push(event);
    }
    expect(new Set(rotation.slice(0, 6))).toEqual(new Set(['blood-moon', 'fog', 'blackout', 'boss', 'stampede', 'outbreak']));
  }
  expect(openings.size).toBeGreaterThan(1);
  expect(zombieRoundEvent(2, 0)).toBeNull();
  expect(zombieRoundEvent(255, 1)).toBeNull();
  expect(zombieRoundEvent(256, 1)).toBeNull();
});

it('reconstructs the warning on a different client and clears modifiers on wipe and restart', () => {
  const w = new ZombieWaves();
  w.start(0, 1);
  w.step(w.nextAt, 0, 1, 1);
  w.toSpawn = 0;
  w.endTick(w.nextAt, 0, 1);
  const next = zombieRoundEvent(w.wave + 1, w.runId);
  expect(next).toBe('blood-moon');
  expect(w.event).toBeNull();
  zombieRoundEvent(2, 7); // A different room runs before this one's next tick.
  w.step(w.nextAt, 0, 1, 1);
  expect(w.event).toBe(next);
  expect(w.quota).toBe(zombiesInWave(2));
  w.endTick(w.nextAt, 0, 0);
  expect(w).toMatchObject({ phase: 'over', event: null });
  w.step(w.nextAt, 0, 0, 0);
  w.start(w.nextAt, 1);
  expect(w).toMatchObject({ phase: 'countdown', event: null, wave: 1, runId: 2 });
});

it('replaces only ordinary slots in an outbreak and preserves the scheduled Collector', () => {
  for (let slot = 0; slot < 100; slot++) {
    const normal = infectedStrain(12, slot);
    const outbreak = infectedStrain(12, slot, 'outbreak');
    if (slot % 5 === 4) {
      expect(normal).toBe('ordinary');
      expect(outbreak).not.toBe('ordinary');
    } else expect(outbreak).toBe(normal);
  }
});
