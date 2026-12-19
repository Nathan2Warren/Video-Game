import { beforeAll, describe, expect, it, onTestFinished } from 'vitest';
import { CITY, initPhysics, PILE_BRACE, PILE_CLIMB, TICK_HZ, ZOMBIE_COUNTDOWN_TICKS, ZOMBIE_ZONE } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());
const { x, z } = ZOMBIE_ZONE;

function perch(count = 4, height = 3, slab = true) {
  const room = new Room(CITY, { mode: 'zombies', traffic: 0, peds: 0 });
  onTestFinished(() => room.dispose());
  const { id } = room.addPlayer();
  const place = (y: number, depth: number = z) => room.sim.setPlayer(id, { ...room.state(id)!, x, y, z: depth, vx: 0, vz: 0, vehicle: 0 });
  place(0);
  const game = room.zombies;
  let tick = 1;
  function run(n: number) {
    for (let i = 0; i < n; i++) game.step(tick++);
    return tick;
  }
  run(ZOMBIE_COUNTDOWN_TICKS + 2);
  game.waves.toSpawn = 0;
  game.allies.clear();
  const enemy = [...game.zombies.values()][0]!;
  game.zombies.clear();
  for (let i = 0; i < count; i++) {
    const id = enemy.id + i;
    game.zombies.set(id, { ...enemy, id, strain: 'ordinary', x: x + (i - 1) * 0.8, y: 0, z: z + 3, runner: false });
  }
  const physics = room.sim.physics;
  if (slab) physics.addStatic({ x, y: height - 0.1, z, hx: 2, hy: 0.1, hz: 2 });
  place(height);
  return { game, physics, run, place, enemies: [...game.zombies.values()], health: () => room.state(id)!.health ?? 100 };
}

describe('Infected piles', () => {
  it('builds gradually beside a slab and steps onto it to attack', () => {
    const { run, game, enemies, health } = perch();
    run(TICK_HZ);
    expect(enemies.every(e => e.y === 0)).toBe(true);
    let climbed = false;
    for (let i = 0; i < 12 * TICK_HZ; i++) {
      const prev = enemies.map(e => e.y);
      run(1);
      for (const [j, e] of enemies.entries()) {
        expect(e.y - prev[j]!).toBeLessThan(0.11);
        if (e.y > 0.1 && e.y < 2.99) expect(Math.max(Math.abs(e.x - x), Math.abs(e.z - z))).toBeGreaterThan(2);
      }
      const peds = game.snapshot();
      if (peds.some(p => p.act === PILE_CLIMB) && peds.filter(p => p.act === PILE_BRACE).length === 2) climbed = true;
      if (health() < 100) break;
    }
    expect(climbed).toBe(true);
    expect(enemies.some(e => e.y > 2.99 && Math.hypot(e.x - x, e.z - z) < 1.5)).toBe(true);
    expect(health()).toBeLessThan(100);
  });

  it('interrupts a pile when defenders spike the exposed landing, leaving ordinary movement clear', () => {
    const { run, enemies, game } = perch(3);
    for (let t = 0; t < 10 * TICK_HZ && !enemies.some(e => e.y > 1.8); t++) run(1);
    expect(enemies.some(e => e.y > 1.8)).toBe(true);
    game.fort.gear.items.push({ kind: 'climbSpikes', id: 1, x, y: 3, z: z + 1.6, yaw: 0,
      owner: 1, panel: 0, remaining: 0, packed: false });
    run(TICK_HZ);
    expect(enemies.every(e => e.y < 0.1)).toBe(true);
    expect(game.barricades.panels).toHaveLength(0);
    game.fort.gear.items[0]!.packed = true;
    run(15 * TICK_HZ);
    expect(enemies.some(e => e.y > 2.99)).toBe(true);
  });

  it('drops the climber when a supporting infected is knocked down', () => {
    const { run, game, enemies } = perch(3);
    for (let t = 0; t < 10 * TICK_HZ && !enemies.some(e => e.y > 1.8); t++) run(1);
    const base = game.snapshot().find(p => p.act === PILE_BRACE && p.y === 0);
    expect(base).toBeDefined();
    game.knockDown(base!.id, run(0));
    run(TICK_HZ);
    expect(enemies.every(e => e.y < 0.1)).toBe(true);
  });

  it('scales an outside wall without entering the solid storey below', () => {
    const { physics, run, enemies } = perch(7);
    physics.addStatic({ x, y: 1.4, z, hx: 2, hy: 1.4, hz: 2 });
    let reached = false;
    for (let i = 0; i < 16 * TICK_HZ && !reached; i++) {
      run(1);
      for (const e of enemies) {
        const edge = Math.max(Math.abs(e.x - x), Math.abs(e.z - z));
        if (e.y < 2.99) expect(edge).toBeGreaterThan(2);
        else if (edge < 1.5) reached = true;
      }
    }
    expect(reached).toBe(true);
  });

  it('lets more than one climber use a taller pile', () => {
    const { run, enemies } = perch(6, 6);
    run(30 * TICK_HZ);
    expect(enemies.filter(e => e.y > 5.95).length).toBeGreaterThanOrEqual(2);
  });

  it('breaks up immediately when the player comes down', () => {
    const { run, enemies, game, place } = perch();
    for (let t = 0; t < 10 * TICK_HZ && !enemies.some(e => e.y > 1.8); t++) run(1);
    expect(enemies.some(e => e.y > 1.8)).toBe(true);
    place(0, z + 4);
    run(1);
    expect(game.snapshot().some(e => e.act)).toBe(false);
    run(TICK_HZ);
    expect(enemies.every(e => e.y < 0.1)).toBe(true);
  });

  it('walks up an accessible slope without forming a pile', () => {
    const { physics, game, enemies, run } = perch(4, 2, false);
    physics.setMound('ramp', { x, y: 0, z, hx: 1, hz: 1, h: 2, spread: 3 });
    for (const e of enemies) e.z = z + 5;
    for (let i = 0; i < 6 * TICK_HZ; i++) {
      run(1);
      expect(game.snapshot().some(e => e.act)).toBe(false);
    }
    expect(enemies.some(e => e.y > 1.9)).toBe(true);
  });

  it('cannot climb into an enclosed upper room', () => {
    const { run, physics, enemies, game } = perch();
    for (const sign of [-1, 1]) {
      physics.addStatic({ x, y: 4.5, z: z + sign * 2, hx: 2, hy: 1.5, hz: 0.1 });
      physics.addStatic({ x: x + sign * 2, y: 4.5, z, hx: 0.1, hy: 1.5, hz: 2 });
    }
    for (let i = 0; i < 10 * TICK_HZ; i++) {
      run(1);
      expect(enemies.every(e => e.y === 0)).toBe(true);
      expect(game.snapshot().some(e => e.act)).toBe(false);
    }
  });

  it('needs enough bodies and a real landing', () => {
    const { run, enemies, place } = perch(2);
    run(7 * TICK_HZ);
    expect(enemies.every(e => e.y === 0)).toBe(true);
    place(1.8, z + 6);
    run(7 * TICK_HZ);
    expect(enemies.every(e => e.y === 0)).toBe(true);
  });
});
