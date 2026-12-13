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
    const previous = new Map<number, { x: number; z: number }>();
    expect(zombieTurnBudget(1)).toBe(2);
    let tick = waves.nextAt;
    for (let placed = 2; placed <= 24; placed += 2) {
      game.step(tick);
      expect(waves.nextAt - tick).toBe(0.7 * TICK_HZ);
      tick = waves.nextAt;
      expect(waves.toSpawn).toBe(24 - placed);
      const alive = [...zombies.values()].filter((z) => z.health > 0);
      expect(alive.length + waves.kills).toBe(placed);
      // Every arrival must start at the only safe corner. Once spawned, the pair should
      // leave it, so check each subsequent step from its last position on both axes.
      for (const enemy of alive) {
        const from = previous.get(enemy.id) ?? { x: ZOMBIE_ZONE.x + 70, z: ZOMBIE_ZONE.z };
        expect(Math.hypot(enemy.x - from.x, enemy.z - from.z)).toBeLessThan(0.5);
        previous.set(enemy.id, { x: enemy.x, z: enemy.z });
      }
      if (placed === 2) expect(Math.hypot(alive[0]!.x - alive[1]!.x, alive[0]!.z - alive[1]!.z)).toBeGreaterThan(0.5);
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

  it('fans out a queue of fast runners and keeps the front row in reach of the survivor', () => {
    const { game } = firstWave(false);
    const { waves, zombies } = game;
    const start = waves.nextAt;
    game.step(start);
    game.allies.clear();
    waves.toSpawn = 0;
    waves.wave = 8;
    const template = [...zombies.values()][0]!;
    const { x, z } = ZOMBIE_ZONE;
    for (let i = 0; i < 24; i++) {
      const id = template.id + i;
      zombies.set(id, { ...template, id, x, y: 0, z: z + 3 + i * 0.24, runner: true });
    }
    const crowd = [...zombies.values()];
    for (let tick = 1; tick <= 3 * TICK_HZ; tick++) {
      game.step(start + tick);
      if (tick < 2 * TICK_HZ) continue;
      let closest = Infinity;
      for (const [i, a] of crowd.entries()) {
        for (let j = i + 1; j < crowd.length; j++) {
          const b = crowd[j]!;
          closest = Math.min(closest, Math.hypot(a.x - b.x, a.z - b.z));
        }
      }
      expect(closest).toBeGreaterThan(0.5);
    }
    expect(crowd.some((a) => a.nextBite > 0)).toBe(true);
  });

  it('keeps a planted Brute fixed and never nudges its neighbour through a barricade', () => {
    const { game } = firstWave(false);
    const { waves, zombies } = game;
    waves.wave = 5;
    const start = waves.nextAt;
    game.step(start);
    game.allies.clear();
    const [brute, other] = zombies.values();
    const { x, z } = ZOMBIE_ZONE;
    Object.assign(brute!, { x, y: 0, z: z + 1.1 });
    Object.assign(other!, { x, y: 0, z: z + 1, runner: false });
    const panel = { id: 1, x, z: z + 0.9, y: 0, yaw: 0, hp: 120 };
    // First start the stomp without a panel between the Brute and its target.
    game.step(start + 1);
    expect(brute!.biteAt).toBeGreaterThan(start + 1);
    Object.assign(other!, { x, z: z + 1, nextBite: start + 10 });
    game.barricades.panels.push(panel);
    game.step(start + 2);
    expect(brute).toMatchObject({ x, z: z + 1.1 });
    expect(other!.z).toBeGreaterThan(panel.z);
    expect(panel.hp).toBe(120);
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
