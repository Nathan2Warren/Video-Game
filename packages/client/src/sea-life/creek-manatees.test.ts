import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { gladesBedY, marineScale, SPECIES, TICK_DT, WATER_LEVEL } from '@game/shared';
import { CreekManatees } from './creek-manatees';
import { SeaLife } from './sea-life';

const x = 1690;
const z = -1160;

describe('Station Creek manatees', () => {
  it('keeps both animals in deep water and facing their travel through a whole circuit', () => {
    const creek = new CreekManatees();
    const at = (t: number) => creek.sample(x, z, 90, t)!.map(a => ({ ...a }));
    let last = at(0);
    let clearance = Infinity, alignment = 1, maxSpeed = 0, minSpeed = Infinity, closest = Infinity;
    for (let i = 1; i <= 1100; i++) {
      const pair = at(i / 4);
      const [adult, calf] = pair;
      closest = Math.min(closest, Math.hypot(adult!.x - calf!.x, adult!.z - calf!.z));
      for (const [j, a] of pair.entries()) {
        const dx = a.x - last[j]!.x, dz = a.z - last[j]!.z;
        const d = Math.hypot(dx, dz);
        maxSpeed = Math.max(maxSpeed, d * 4);
        minSpeed = Math.min(minSpeed, d * 4);
        alignment = Math.min(alignment, -(Math.sin(a.yaw) * dx + Math.cos(a.yaw) * dz) / d);
        const species = SPECIES[a.species];
        const half = species.length * marineScale(a.id) / 2;
        for (const offset of [-half, 0, half]) {
          const bed = gladesBedY(a.x - Math.sin(a.yaw) * offset, a.z - Math.cos(a.yaw) * offset);
          clearance = Math.min(clearance, WATER_LEVEL - bed - species.minDepth);
        }
      }
      last = pair;
    }
    expect(clearance).toBeGreaterThan(0);
    expect(alignment).toBeGreaterThan(0.99);
    expect(minSpeed).toBeGreaterThan(0.54);
    expect(maxSpeed).toBeLessThan(0.73);
    expect(closest).toBeGreaterThan(1.5);
    expect(at(5)).toEqual(new CreekManatees().sample(x, z, 90, 5));
    expect(creek.sample(0, 0, 90, 5)).toBeNull();
  });

  it('uses one herd, breathes once per rise and goes away with distance or without Sawgrass', () => {
    const options = { count: 5, range: 90, lod: 1, manatees: 8 };
    const cam = new THREE.PerspectiveCamera();
    cam.position.set(x, 1, z);
    const city = new SeaLife(null, options);
    city.update([], cam, TICK_DT, 0);
    expect(city.drawn).toBe(0);
    city.dispose();

    const life = new SeaLife(null, { ...options, sawgrass: true });
    const splashes: number[] = [];
    life.onBreath = (_x, _z, size) => splashes.push(size);
    for (let i = 0; i < 30 / TICK_DT; i++) life.update([], cam, TICK_DT, i);
    expect(splashes).toEqual([0.45, 0.25]);
    expect(life.drawn).toBe(2);
    expect(life.group.children).toHaveLength(1);
    cam.position.set(0, 2, 0);
    life.update([], cam, TICK_DT, 0);
    expect(life.drawn).toBe(0);
    life.dispose();

    const limited = new SeaLife(null, { ...options, sawgrass: true, manatees: 1 });
    cam.position.set(x, 1, z);
    limited.update([], cam, TICK_DT, 0);
    expect(limited.drawn).toBe(1);
    limited.dispose();
  });
});
