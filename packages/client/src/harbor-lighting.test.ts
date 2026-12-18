import { expect, it } from 'vitest';
import { TICK_HZ, type ZombieCityStage } from '@game/shared';
import { FULL_POWER, HarborLighting, powerAt } from './harbor-lighting';

const city = (stage: ZombieCityStage, stageTick = 0) => ({ runId: 1, stage, stageTick, rainStart: 0 });

it('powers every district across a stage change, then returns to the current blackout and weather', () => {
  const restored = new HarborLighting(), normal = new HarborLighting();
  const grid = city('grid-failure'), storm = city('storm', 20 * TICK_HZ);
  const until = 24 * TICK_HZ;
  for (const stage of [grid, storm]) {
    const tick = stage.stageTick + 2 * TICK_HZ;
    restored.update(stage, tick, undefined, null, 2, until);
    normal.update(stage, tick);
    expect(restored.banks).toEqual(FULL_POWER);
    expect(restored.fog).toBe(normal.fog);
    expect(restored.hour).toBe(normal.hour);
  }
  restored.update(storm, until, undefined, null, 2, until);
  expect(restored.banks.toArray()).toEqual([0, 0, 0, 0]);
});

it('cuts opposite Harbor Key blocks four seconds apart, keeping adjacent blocks powered', () => {
  const lights = new HarborLighting();
  const rolling = city('rolling-blackouts');
  lights.update(rolling, 4 * TICK_HZ);
  expect(lights.banks.toArray()).toEqual([0, 1, 1, 1]);
  lights.update(rolling, 8 * TICK_HZ, 200);
  expect(powerAt(lights.banks, { x: 18, z: -202 })).toBe(0);
  expect(powerAt(lights.banks, { x: -13, z: -203 })).toBe(1);
  expect(powerAt(lights.banks, { x: 11, z: -230 })).toBe(1);
  expect(powerAt(lights.banks, { x: -39, z: -259 })).toBe(0);
  expect(lights.shoulder).toBe(true);
});

it('lets dusk and fog build across the fight while power still cuts in eight seconds', () => {
  const lights = new HarborLighting();
  const grid = city('grid-failure', 100);
  lights.update(grid, grid.stageTick + 8 * TICK_HZ);
  expect(lights.banks.toArray()).toEqual([0, 0, 0, 0]);
  expect(lights.hour).toBeLessThan(20);
  expect(lights.fog).toBeLessThan(0.0041);
  lights.update(grid, grid.stageTick + 45 * TICK_HZ);
  expect(lights.hour).toBeCloseTo(20.2);
  expect(lights.fog).toBeCloseTo(0.0055, 6);
  lights.update(grid, grid.stageTick + 90 * TICK_HZ);
  expect(lights.hour).toBe(20.45);
  expect(lights.fog).toBeCloseTo(0.007, 6);
});

it('continues an interrupted fade, turns the shoulder on even on a skipped warning and resets dry', () => {
  const lights = new HarborLighting();
  lights.update(city('rolling-blackouts'), 2 * TICK_HZ);
  const before = [lights.hour, lights.fog, ...lights.banks.toArray()];
  const grid = city('grid-failure', 2 * TICK_HZ);
  lights.update(grid, grid.stageTick);
  expect([lights.hour, lights.fog, ...lights.banks.toArray()]).toEqual(before);
  expect(lights.shoulder).toBe(true);
  lights.update(grid, grid.stageTick + 8 * TICK_HZ);
  expect(lights.banks.toArray()).toEqual([0, 0, 0, 0]);
  lights.update(city('storm', 20 * TICK_HZ), 40 * TICK_HZ);
  expect(Math.exp(-((lights.fog * 20) ** 2))).toBeGreaterThan(0.9);
  lights.update(undefined, 0);
  expect(lights.banks).toEqual(FULL_POWER);
  expect(lights.fog).toBe(0);
  expect(lights.shoulder).toBe(false);
  expect(lights.hour).toBe(17.5);
});
