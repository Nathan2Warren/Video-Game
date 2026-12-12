import { beforeAll, describe, expect, it, onTestFinished } from 'vitest';
import { CITY, initPhysics, Simulation, TICK_HZ, ZOMBIE_ZONE, zombieTurnBudget, type WalkNode } from '@game/shared';
import { Zombies } from './zombies';

beforeAll(() => initPhysics());

function firstWave(secondPlayer: boolean) {
  const sim = new Simulation(CITY);
  onTestFinished(() => sim.dispose());
  const { x, z } = ZOMBIE_ZONE;
  const player = { x, y: 0, z, vx: 0, vz: 0, yaw: 0, vehicle: 0 };
  sim.setPlayer(1, player);
  if (secondPlayer) sim.setPlayer(2, { ...player, x: x + 70 });
  const nodes: WalkNode[] = [
    { id: 0, x: x + 70, z, edges: [{ to: 1 }] },
    { id: 1, x: x + 20, z, edges: [{ to: 0 }, { to: 3 }] },
    { id: 2, x: x + 50, z, edges: [] },
    { id: 3, x: x + 90, z, edges: [{ to: 1 }] },
  ];
  // Random draws always hit the too-close corner. A scan must skip an isolated node
  // and a distant one, then wrap to the only usable corner, if nobody is there.
  const zombies = new Zombies(sim, nodes, {
    int: (min, max) => max === nodes.length ? 1 : min,
    next: () => 0.5,
  }, { hurt: () => {}, shot: () => {} });
  zombies.step(1);
  return zombies;
}

describe('Survival wave placement', () => {
  it('places all 24 in pairs even when every random attempt misses, pausing at 16 alive', () => {
    const game = firstWave(false);
    const { waves, zombies } = game;
    expect(zombieTurnBudget(1)).toBe(2);
    let tick = waves.nextAt;
    for (let placed = 2; placed <= 24; placed += 2) {
      game.step(tick);
      expect(waves.nextAt - tick).toBe(0.7 * TICK_HZ);
      tick = waves.nextAt;
      expect(waves.toSpawn).toBe(24 - placed);
      const alive = [...zombies.values()].filter((z) => z.health > 0);
      expect(alive.length + waves.kills).toBe(placed);
      for (const enemy of alive) expect(enemy.x).toBeCloseTo(ZOMBIE_ZONE.x + 70, 0);
      if (placed === 16) {
        // The next pair waits for room, without spending any of the remaining eight.
        game.step(tick);
        expect(waves.toSpawn).toBe(8);
        for (const enemy of alive) game.damage(enemy.id, enemy.health, tick);
        tick++;
      }
    }
    expect(waves.kills).toBe(16);
  });

  it('does not stall or spawn on a teammate when no eligible corner exists', () => {
    const game = firstWave(true);
    for (let i = 0; i < 100 && game.waves.phase !== 'breather'; i++) game.step(game.waves.nextAt);
    expect(game.zombies.size).toBe(0);
    expect(game.waves.phase).toBe('breather');
  });
});
