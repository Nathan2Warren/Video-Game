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
  return { game: zombies, sim };
}

describe('Survival wave placement', () => {
  it('places all 24 in pairs even when every random attempt misses, pausing at 16 alive', () => {
    const { game } = firstWave(false);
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

  it('holds the whole quota without rewards until a corner is safe, then resumes at the normal cadence and cap', () => {
    const { game, sim } = firstWave(true);
    const { waves } = game;
    // More than enough time for all ten batches of the two-player opener.
    const start = waves.nextAt;
    const gap = 0.7 * TICK_HZ;
    for (let tick = start; tick <= start + 12 * gap; tick++) game.step(tick);
    expect(game.zombies.size).toBe(0);
    expect(game.stateFor(1)).toMatchObject({ phase: 'wave', wave: 1, left: 30, points: 0, scrap: 120, kills: 0 });
    expect(waves.nextAt).toBe(start + 13 * gap);

    // The teammate returns from the only usable corner. No catch-up burst.
    sim.setPlayer(2, { ...sim.players.get(2)!, x: ZOMBIE_ZONE.x + 1 });
    const resume = waves.nextAt;
    game.step(resume - 1);
    expect(game.zombies.size).toBe(0);
    game.step(resume);
    expect(game.zombies.size).toBe(3);
    expect(waves.toSpawn).toBe(27);
    for (let i = 1; i <= 5; i++) game.step(resume + i * gap);
    expect(game.zombies.size).toBe(16);
    expect(waves.toSpawn).toBe(14);
    for (let i = 0; i < 6; i++) {
      const tick = waves.nextAt;
      for (const enemy of game.zombies.values()) if (enemy.health > 0) game.damage(enemy.id, enemy.health, tick);
      game.step(tick);
    }
    expect(game.stateFor(1)).toMatchObject({ phase: 'breather', left: 0, kills: 30, points: 25 });
  });

  it('does not record a run when the whole squad leaves without any arrivals', () => {
    const { game, sim } = firstWave(true);
    for (let i = 0; i < 20; i++) game.step(game.waves.nextAt);
    sim.removePlayer(1);
    sim.removePlayer(2);
    game.step(game.waves.nextAt);
    expect(game.waves.phase).toBe('over');
    expect(game.waves.results).toEqual([]);
  });
});
