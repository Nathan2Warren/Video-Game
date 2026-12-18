import { expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { TICK_HZ, carCabin, zombieRoundEvent, type ZombieCityStage, type ZombieStateMessage } from '@game/shared';
import { FULL_POWER, HarborLighting, ShoulderLight } from './harbor-lighting';
import { PROFILES } from './quality';
import { SkyLight } from './sky-light';
import { World } from './world';
import { ZombieCity } from './zombie-city';
import { ZombieForts } from './zombie-forts';

const city = (stage: ZombieCityStage, stageTick = 0) => ({ runId: 1, stage, stageTick, rainStart: 0, baseline: true });

it('reconstructs weather on a mid-wave join and ignores stale deltas after the clear', () => {
  const wave = Array.from({ length: 80 }, (_, i) => i + 9).find(w => zombieRoundEvent(w, 1) === 'fog')!;
  const state = { phase: 'wave', wave, city: city('isolation'), revision: 2, squad: { runId: 1 } } as ZombieStateMessage;
  const feed = new ZombieCity();
  feed.accept(state);
  expect(feed.event).toBe('fog');
  feed.accept({ wave, squad: state.squad, revision: 3, phase: 'breather' });
  expect(feed.accept(state)).toBe(false);
  expect(feed.event).toBeNull();
  feed.reset();
  feed.accept(state);
  feed.reset();
  expect(feed.event).toBeNull();
});

it.each(['blood-moon', 'blackout', 'fog'] as const)('fades %s without interrupting the underlying city clock', event => {
  const lights = new HarborLighting(), baseline = new HarborLighting();
  const first = city('outbreak'), next = city('evacuation', 2 * TICK_HZ);
  baseline.update(first, 0);
  lights.update(first, 0, undefined, event, 1);
  expect(lights.hour).toBe(event === 'fog' ? 17.5 : 20);
  lights.update(first, TICK_HZ, undefined, event, 1);
  if (event === 'fog') {
    expect(Math.exp(-((lights.fog * 20) ** 2))).toBeGreaterThan(0.65);
    expect(Math.exp(-((lights.fog * 60) ** 2))).toBeLessThan(0.05);
  } else {
    expect(lights.sky).toBe(event === 'blackout' ? -1 : 1);
    expect(lights.banks.toArray()).toEqual(event === 'blackout' ? [0, 0, 0, 0] : FULL_POWER.toArray());
  }
  lights.update(next, 24 * TICK_HZ, undefined, event);
  baseline.update(next, 26 * TICK_HZ);
  lights.update(next, 26 * TICK_HZ);
  expect(lights.hour).toBe(baseline.hour);
  expect(lights.fog).toBeCloseTo(baseline.fog, 8);
  expect(lights.fogColor).toEqual(baseline.fogColor);
  expect(lights.banks).toEqual(baseline.banks);
  expect(lights.shoulder).toBe(false);
  lights.update(next, 30 * TICK_HZ, undefined, event);
  lights.update(undefined, 0);
  expect(lights.sky).toBe(0);
  expect(lights.fog).toBe(0);
  expect(lights.banks).toEqual(FULL_POWER);
});

it('requests only a spread bake at each end of a daylight-to-night event, even at low FPS', () => {
  const texture = new THREE.Texture();
  const current = vi.spyOn(SkyLight.prototype, 'texture', 'get').mockReturnValue(texture);
  const bake = vi.spyOn(SkyLight.prototype, 'bakeNow').mockImplementation(() => {});
  const request = vi.spyOn(SkyLight.prototype, 'request').mockImplementation(() => {});
  const world = new World({} as THREE.WebGPURenderer, PROFILES.low);
  try {
    world.setTimeOfDay(17.5, true);
    const before = world.lightLevels;
    const stage = city('outbreak');
    const lights = new HarborLighting();
    for (const event of ['blood-moon', null] as const) {
      for (let i = 1; i <= 8; i++) {
        lights.update(stage, i * TICK_HZ / 4, undefined, event, 0.25);
        world.setTimeOfDay(lights.hour, false, lights.sky);
        if (event) expect(world.lightLevels.env).toBeLessThanOrEqual(before.env);
        world.stepEnvironment();
      }
      if (event) {
        world.setRoomShade(1);
        world.setRoomShade(0);
        expect(world.lightLevels.env).toBeGreaterThan(before.env);
      }
    }
    expect(bake).toHaveBeenCalledOnce();
    expect(request).toHaveBeenCalledTimes(2);
    expect(world.lightLevels).toEqual(before);
  } finally {
    current.mockRestore();
    bake.mockRestore();
    request.mockRestore();
    world.dispose();
    texture.dispose();
  }
});

it('dims the already dark island but keeps shoulder and generator lights on Low', () => {
  const lights = new HarborLighting();
  const stage = city('isolation');
  const tick = 150 * TICK_HZ;
  lights.update(stage, tick, undefined, 'blackout');
  expect(lights.shoulder).toBe(true);
  expect(lights.banks.toArray()).toEqual([0, 0, 0, 0]);
  const bake = vi.spyOn(SkyLight.prototype, 'bakeNow').mockImplementation(() => {});
  const world = new World({} as THREE.WebGPURenderer, PROFILES.low);
  const shoulder = new ShoulderLight(world.scene, true);
  const forts = new ZombieForts((_, m) => m, car => carCabin(car));
  try {
    world.setTimeOfDay(lights.hour);
    const before = world.lightLevels;
    world.setTimeOfDay(lights.hour, false, lights.sky);
    expect(world.lightLevels.hemi).toBeLessThan(before.hemi * 0.5);
    expect(world.lightLevels.env).toBeLessThan(before.env * 0.5);
    expect(world.lightLevels.exposure).toBe(before.exposure);
    const player = { x: 18, y: 0, z: -182 };
    shoulder.update(player, 0, -lights.sky);
    expect(shoulder.pool.visible).toBe(true);
    expect(shoulder.pool.material.opacity).toBeGreaterThan(1);
    expect(world.scene.children.some(o => o instanceof THREE.PointLight)).toBe(false);
    const state = { phase: 'wave', wave: 12, squad: { runId: 1 },
      fort: { power: [12, 0, 11], cars: [], missing: 0 } } as unknown as ZombieStateMessage;
    forts.begin(state);
    forts.draw(state, [], [], undefined, player, tick);
    expect(forts.mask).toBe(1);
    const lamps = forts.group.getObjectByName('Refuge lamps') as THREE.InstancedMesh;
    expect(lamps.count).toBeGreaterThan(0);
    lights.update(stage, tick + 2 * TICK_HZ);
    shoulder.update(player, 0, -lights.sky);
    expect(shoulder.pool.material.opacity).toBe(1);
    world.setTimeOfDay(lights.hour, false, lights.sky);
    expect(world.lightLevels).toEqual(before);
    world.setTimeOfDay(lights.hour, false, 1);
    const moon = world.scene.children.find(o => o instanceof THREE.DirectionalLight)!;
    expect(moon.color.r).toBeGreaterThan(moon.color.b);
    world.setTimeOfDay(lights.hour, false, 1);
    expect(world.envBakes).toBe(4);
    world.setTimeOfDay(lights.hour, false, 0);
    expect(moon.color.r).toBeLessThan(moon.color.b);
  } finally {
    bake.mockRestore();
    forts.dispose();
    shoulder.dispose();
    world.dispose();
  }
});
