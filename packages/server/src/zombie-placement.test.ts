import { beforeAll, describe, expect, it, onTestFinished } from 'vitest';
import { CITY, initPhysics, Simulation, TICK_HZ, ZOMBIE_ZONE, zombieTurnBudget, type WalkNode, type ZombieCityState, ZOMBIE_BREATHER_TICKS, zombiesInWave } from '@game/shared';
import { Zombies } from './zombies';

beforeAll(() => initPhysics());

function firstWave(secondPlayer: boolean, largerHordes = false) {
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
  const changes: ZombieCityState[] = [];
  const zombies = new Zombies(sim, nodes, {
    int: (min, max) => max === nodes.length ? 1 : min,
    next: () => 0.5,
  }, { hurt: () => {}, shot: () => {}, lookYaw: () => 0, cityChanged: (city) => changes.push(city) }, true, 0, largerHordes);
  zombies.step(1);
  return { game: zombies, sim, changes, nodes };
}

describe('Survival wave placement', () => {
  it('holds blocked arrivals and fills each new limit through wave twelve, down to the final three', () => {
    const { game, sim } = firstWave(true, true);
    const { waves, zombies } = game;
    const limits = [32, 40, 48, 52, 56, 60, 64, 68, 72, 76, 80, 84, 84];
    const live = () => [...zombies.values()].filter((z) => z.health > 0);
    game.allies.clear();
    for (const [i, limit] of limits.entries()) {
      const quota = zombiesInWave(i + 1, 2);
      const second = sim.players.get(2)!;
      second.x = ZOMBIE_ZONE.x + 70;
      game.step(waves.nextAt);
      expect(waves).toMatchObject({ wave: i + 1, quota, resolved: 0, toSpawn: quota });
      second.x = ZOMBIE_ZONE.x + 1;
      for (let n = 0; n < limit && live().length < limit; n++) game.step(waves.nextAt);
      expect(live()).toHaveLength(limit);
      expect(waves.toSpawn).toBe(quota - limit);
      game.step(waves.nextAt);
      expect(live()).toHaveLength(limit);
      let tick = waves.nextAt;
      for (let n = 0; n < quota && waves.toSpawn; n++) {
        for (const z of live()) game.damage(z.id, z.health, tick);
        game.step(tick);
        tick = waves.nextAt;
      }
      expect(waves.toSpawn).toBe(0);
      // The final batch can contain fewer than three. All survivors must see exactly the same count.
      // Defeat any remaining Boomers before measuring the final group, including their runners.
      const last = live().sort((a, b) => Number(b.strain === 'boomer') - Number(a.strain === 'boomer'));
      for (const z of last.slice(0, -3)) game.damage(z.id, z.health, tick);
      game.step(tick++);
      const final = live();
      for (const z of final.slice(0, -3)) game.damage(z.id, z.health, tick);
      game.step(tick);
      expect(game.stateFor(1).left).toBe(Math.min(final.length, 3));
      expect(game.stateFor(2).left).toBe(game.stateFor(1).left);
      for (const z of live()) game.damage(z.id, z.health, tick);
      game.step(tick + 1);
      expect(waves).toMatchObject({ phase: 'breather', resolved: quota, nextAt: tick + 1 + ZOMBIE_BREATHER_TICKS });
    }
  });

  it('places all 48 in fours even when every random attempt misses, pausing at 36 alive', () => {
    const { game } = firstWave(false);
    const { waves, zombies } = game;
    const previous = new Map<number, { x: number; z: number }>();
    expect(zombieTurnBudget(1)).toBe(2);
    let tick = waves.nextAt;
    for (let placed = 4; placed <= 48; placed += 4) {
      game.step(tick);
      expect(waves.nextAt - tick).toBe(0.7 * TICK_HZ);
      tick = waves.nextAt;
      expect(waves.toSpawn).toBe(48 - placed);
      const alive = [...zombies.values()].filter((z) => z.health > 0);
      expect(alive.length + waves.kills).toBe(placed);
      // Every arrival must start at the only safe corner. Once spawned, the group should
      // leave it, so check each subsequent step from its last position on both axes.
      for (const enemy of alive) {
        const from = previous.get(enemy.id) ?? { x: ZOMBIE_ZONE.x + 70, z: ZOMBIE_ZONE.z };
        expect(Math.hypot(enemy.x - from.x, enemy.z - from.z)).toBeLessThan(0.5);
        previous.set(enemy.id, { x: enemy.x, z: enemy.z });
      }
      if (placed === 4) expect(Math.hypot(alive[0]!.x - alive[1]!.x, alive[0]!.z - alive[1]!.z)).toBeGreaterThan(0.5);
      if (placed === 36) {
        // The next group waits for room, without spending any of the remaining quota.
        game.step(tick);
        expect(waves.toSpawn).toBe(48 - placed);
        for (const enemy of alive) game.damage(enemy.id, enemy.health, tick);
        tick++;
      }
    }
    expect(waves.kills).toBe(36);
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
    for (let tick = start; tick <= start + 32 * gap; tick++) game.step(tick);
    expect(game.zombies.size).toBe(0);
    expect(game.stateFor(1)).toMatchObject({ phase: 'wave', wave: 1, left: 60, points: 0, scrap: 120, kills: 0 });
    expect(waves).toMatchObject({ quota: 60, resolved: 0, city: { stage: 'outbreak', stageTick: start } });
    expect(waves.nextAt).toBe(start + 33 * gap);

    // The teammate returns from the only usable corner. No catch-up burst.
    sim.setPlayer(2, { ...sim.players.get(2)!, x: ZOMBIE_ZONE.x + 1 });
    const resume = waves.nextAt;
    game.step(resume - 1);
    expect(game.zombies.size).toBe(0);
    game.step(resume);
    expect(game.zombies.size).toBe(6);
    expect(waves.toSpawn).toBe(54);
    for (let i = 1; i <= 5; i++) game.step(resume + i * gap);
    expect(game.zombies.size).toBe(36);
    expect(waves.toSpawn).toBe(24);
    for (let i = 0; i < 5; i++) {
      const tick = waves.nextAt;
      for (const enemy of game.zombies.values()) if (enemy.health > 0) game.damage(enemy.id, enemy.health, tick);
      game.step(tick);
    }
    expect(game.stateFor(1)).toMatchObject({ phase: 'breather', left: 0, kills: 60, points: 25 });
    expect(waves.resolved).toBe(60);
  });

  it.each([1, 4])('emits six transitions through nine real waves for %i survivors', (players) => {
    const { game, sim, changes } = firstWave(false);
    for (let id = 2; id <= players; id++) sim.setPlayer(id, { ...sim.players.get(1)! });
    const { waves } = game;
    expect(waves.city).toBeNull();
    for (let wave = 1; wave <= 9; wave++) {
      const start = waves.nextAt;
      game.step(start);
      const quota = zombiesInWave(wave, players);
      expect(waves).toMatchObject({ wave, quota, resolved: 0 });
      if ([1, 4, 7].includes(wave)) expect(waves.city?.stageTick).toBe(start);
      let tick = start;
      for (let batch = 0; batch < quota && waves.phase === 'wave'; batch++) {
        const before = waves.resolved;
        tick = waves.nextAt;
        for (const enemy of game.zombies.values()) {
          if (enemy.health > 0) game.damage(enemy.id, enemy.health, tick);
        }
        game.step(tick);
        const half = Math.ceil(quota / 2);
        if ([2, 5, 8].includes(wave) && before < half && waves.resolved >= half) {
          expect(waves.city?.stageTick).toBe(tick);
        }
      }
      expect(waves).toMatchObject({ phase: 'breather', resolved: quota, nextAt: tick + ZOMBIE_BREATHER_TICKS });
      const current = waves.city;
      game.step(waves.nextAt - 1);
      expect(waves.city).toBe(current);
    }
    expect(changes.map((c) => c.stage)).toEqual([
      'outbreak', 'evacuation', 'rolling-blackouts', 'grid-failure', 'storm', 'isolation',
    ]);
    expect(changes.every((c) => c.runId === game.stateFor(1).squad.runId)).toBe(true);
    expect(waves.city).toBe(changes[5]);

    // A wipe at the next wave boundary freezes Isolation through results.
    for (const player of sim.players.values()) player.health = 0;
    game.step(waves.nextAt);
    expect(waves.phase).toBe('over');
    expect(waves.city).toBe(changes[5]);
    const reset = waves.nextAt;
    game.step(reset);
    expect(waves).toMatchObject({ phase: 'idle', quota: 0, resolved: 0, city: null, blackoutWarningTick: null });
    expect(game.targets()).toHaveLength(0);
    expect(game.zombies.size).toBe(0);
    sim.players.get(1)!.health = 100;
    game.step(reset + 1);
    expect(waves.phase).toBe('countdown');
    expect(changes).toHaveLength(6);
    game.step(waves.nextAt);
    expect(changes[6]).toMatchObject({ stage: 'outbreak', runId: changes[0]!.runId + 1, rainStart: 0 });
    expect(game.stateFor(1).squad.runId).toBe(changes[6]!.runId);
  });

  it('waits at 35 defeats for the returning scheduled enemy and never replays the midpoint to joiners', () => {
    const { game, sim, changes, nodes } = firstWave(false);
    const { waves } = game;
    waves.wave = 2;
    game.step(waves.nextAt);
    for (let batch = 0; batch < 8; batch++) {
      for (const z of game.zombies.values()) if (z.health > 0) game.damage(z.id, z.health, waves.nextAt);
      game.step(waves.nextAt);
    }
    const [first, second, ...rest] = [...game.zombies.values()].filter((z) => z.health > 0);
    for (const z of rest) game.damage(z.id, z.health, waves.nextAt - 3);
    const tick = waves.nextAt - 3;
    expect(game.damage(first!.id, 999, tick)).toBe(true);
    expect(game.damage(first!.id, 999, tick)).toBe(false);
    game.step(tick);
    expect(waves).toMatchObject({ resolved: 35, kills: 35, city: { stage: 'outbreak' } });
    second!.z += 500;
    // Open a real, dry return lane down the avenue behind both observers.
    nodes[0]!.x = ZOMBIE_ZONE.x;
    nodes[0]!.z = ZOMBIE_ZONE.z + 32;
    const scrap = game.squad.scrap;
    game.step(tick + 1);
    expect(game.zombies.has(second!.id)).toBe(false);
    expect(waves).toMatchObject({ resolved: 35, kills: 35, city: { stage: 'outbreak' } });
    expect(game.stateFor(1).left).toBe(37);
    expect(game.squad.scrap).toBe(scrap);
    sim.setPlayer(2, { ...sim.players.get(1)! });
    game.join(2);
    game.join(1);
    game.step(tick + 2);
    expect(game.isPlaying(2)).toBe(true);
    expect(game.stateFor(2).left).toBe(37);
    expect(changes.map(c => c.stage)).toEqual(['outbreak']);
    expect(game.zombies.get(second!.id)).toBe(second);
    expect(second!.z).toBe(nodes[0]!.z);
    expect(game.damage(second!.id, 999, tick + 3)).toBe(true);
    expect(game.damage(second!.id, 999, tick + 3)).toBe(false);
    game.step(tick + 3);
    expect(waves).toMatchObject({ resolved: 36, kills: 36, city: { stage: 'evacuation', stageTick: tick + 3 } });
    const current = waves.city;
    sim.setPlayer(3, { ...sim.players.get(1)! });
    game.join(3);
    game.join(1);
    game.step(tick + 4);
    expect(waves.city).toBe(current);
    expect(waves.quota).toBe(72);
    expect(changes.map((c) => c.stage)).toEqual(['outbreak', 'evacuation']);
  });

  it('reserves every slot offshore, waits for an unseen approach, then pays only after real defeats', () => {
    const { game, sim, nodes } = firstWave(false);
    const w = game.waves;
    const p = sim.players.get(1)!;
    const living = () => [...game.zombies.values()].filter(z => z.health > 0);
    for (let i = 0; i < 12; i++) {
      game.step(w.nextAt);
      game.allies.clear();
      if (i < 11) for (const z of living()) game.damage(z.id, z.health, w.nextAt);
    }
    const four = living();
    const tick = w.nextAt;
    expect(four).toHaveLength(4);
    nodes.splice(0, nodes.length,
      { id: 0, x: p.x, z: p.z, edges: [{ to: 1 }] },
      { id: 1, x: p.x, z: p.z - 32, edges: [{ to: 0 }] });
    p.z += 600;
    game.step(tick);
    game.step(tick + 1);
    expect(game.stateFor(1)).toMatchObject({ phase: 'wave', left: 4, kills: 44, points: 0, scrap: 560, trail: { kind: 'street' } });
    expect(living()).toHaveLength(0);
    p.z = ZOMBIE_ZONE.z;
    // The only approach faces the camera. Keep the bodies pending.
    game.step(tick + 16);
    expect(living()).toHaveLength(0);
    expect(w.resolved).toBe(44);
    nodes[1]!.z = p.z + 32;
    for (let i = 0; i < 4; i++) {
      const now = tick + 31 + i * 6;
      game.step(now);
      expect(living()).toEqual([four[i]]);
      expect(game.stateFor(1).left).toBe(4 - i);
      expect(game.damage(four[i]!.id, 999, now)).toBe(true);
      expect(game.damage(four[i]!.id, 999, now)).toBe(false);
    }
    game.step(tick + 50);
    game.step(tick + 51);
    expect(game.stateFor(1)).toMatchObject({ phase: 'breather', left: 0, kills: 48, points: 25, scrap: 660 });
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
