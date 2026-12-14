import { beforeAll, describe, expect, it, onTestFinished } from 'vitest';
import { CITY, initPhysics, PLAYER_RADIUS, RUBBLE_HEIGHT, TICK_HZ, ZOMBIE_COUNTDOWN_TICKS, ZOMBIE_ZONE } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

const { x, z } = ZOMBIE_ZONE;
const wall = { id: 9_910_001, building: 'test-wall', x, y: 1.5, z, hx: 6, hy: 1.5, hz: 0.12, kind: 'wall', storey: 0 } as const;

function chase() {
  const room = new Room(CITY, { mode: 'zombies', traffic: 0, peds: 0 });
  onTestFinished(() => room.dispose());
  const { id } = room.addPlayer();
  const put = (px: number, pz: number) => room.sim.setPlayer(id, { ...room.state(id)!, x: px, y: 0, z: pz, vx: 0, vz: 0, vehicle: 0 });
  put(x, z - 3);
  const game = room.zombies;
  let tick = 1;
  const run = (n: number) => {
    for (let i = 0; i < n; i++) game.step(tick++);
  };
  run(ZOMBIE_COUNTDOWN_TICKS + 2);
  game.waves.toSpawn = 0;
  const [enemy, ...others] = game.zombies.values();
  for (const other of others) other.health = 0;
  Object.assign(enemy!, { x, y: 0, z: z + 1.5, runner: false, strain: 'ordinary' });
  return { physics: room.sim.physics, enemy: enemy!, run, put, game };
}

describe('Infected in damaged buildings', () => {
  it('stops the whole body at a surviving panel, then walks over its rubble when it breaks', () => {
    const { physics, enemy, run } = chase();
    physics.addChunk(wall);
    run(TICK_HZ);
    expect(enemy.z).toBeGreaterThanOrEqual(z + wall.hz + PLAYER_RADIUS - 0.01);
    physics.removeChunk(wall.id);
    let high = 0;
    for (let i = 0; i < TICK_HZ; i++) {
      run(1);
      high = Math.max(high, enemy.y);
    }
    expect(high).toBeGreaterThanOrEqual(RUBBLE_HEIGHT - 0.02);
    expect(enemy.z).toBeLessThan(z - 0.7);
    expect(enemy.y).toBeCloseTo(0, 2);
  });

  it('keeps an immobile infected above fresh and growing rubble under a surviving roof', () => {
    const { physics, enemy, run } = chase();
    enemy.downUntil = 10000;
    enemy.z = z;
    physics.addStatic({ x, y: 6, z, hx: 4, hy: 0.12, hz: 4 });
    physics.addChunk(wall);
    physics.removeChunk(wall.id);
    run(1);
    expect(enemy.y).toBeCloseTo(RUBBLE_HEIGHT, 2);
    for (const h of [0.8, 2.4]) {
      physics.setMound('test-wall', { x, y: 0, z, hx: 2, hz: 2, h, spread: h * 1.5 });
      run(2);
      expect(enemy.y).toBeCloseTo(h, 2);
    }
    physics.setMound('test-wall', null);
    physics.clearRubble('test-wall');
    run(TICK_HZ);
    expect(enemy.y).toBeCloseTo(0, 2);
  });

  it('walks on an upper floor and lands on the next intact floor after it gives way', () => {
    const { physics, enemy, run } = chase();
    physics.addStatic({ x, y: 2.9, z, hx: 4, hy: 0.1, hz: 4 });
    physics.addChunk({ ...wall, kind: 'slab', storey: 2, y: 5.9, hy: 0.1, hz: 4 });
    enemy.y = 6;
    run(6);
    expect(enemy.y).toBeCloseTo(6, 2);
    physics.removeChunk(wall.id);
    run(3);
    expect(enemy.y).toBeLessThan(6);
    expect(enemy.y).toBeGreaterThan(3);
    run(TICK_HZ);
    expect(enemy.y).toBeCloseTo(3, 2);
  });
});
