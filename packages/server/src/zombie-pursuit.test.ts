import { beforeAll, describe, expect, it, onTestFinished } from 'vitest';
import { CITY, initPhysics, SUPPLY_SITES, TICK_HZ, ZOMBIE_COUNTDOWN_TICKS, ZOMBIE_ZONE, zombieRunSpeed } from '@game/shared';
import { Room } from './room';
import { ZombiePursuit } from './zombie-pursuit';

beforeAll(() => initPhysics());

function chase(x: number, z: number, targetX: number, targetZ: number) {
  const room = new Room(CITY, { mode: 'zombies', peds: 0, traffic: 0 });
  onTestFinished(() => room.dispose());
  const id = room.addPlayer().id;
  const game = room.zombies;
  game.step(1);
  let tick = ZOMBIE_COUNTDOWN_TICKS + 1;
  game.step(tick);
  game.waves.toSpawn = 0;
  game.allies.clear();
  const [enemy, ...others] = game.zombies.values();
  for (const other of others) other.health = 0;
  const runner = enemy!;
  Object.assign(runner, { x, y: 0, z, runner: true });
  const player = room.sim.players.get(id)!;
  Object.assign(player, { x: targetX, y: 0, z: targetZ });
  const step = () => game.step(++tick);
  return { physics: room.sim.physics, runner, player, step };
}

describe('Zombie pursuit', () => {
  it('waits through two six-second stalls, resetting for a real detour, climb or attack', () => {
    const { physics, runner, player } = chase(30, -230, 30, -216);
    const pursuit = new ZombiePursuit(physics);
    const target = { ...player, id: 1 };
    const turn = { x: 36, z: -230 };
    for (let t = 1; t <= 12 * TICK_HZ; t++) {
      expect(pursuit.stalled(runner, t)).toBe(false);
      pursuit.track(runner, target, turn, t, false);
    }
    expect(pursuit.stalled(runner, 361)).toBe(true);
    runner.x += 1.1;
    pursuit.track(runner, target, turn, 361, false);
    expect(pursuit.stalled(runner, 362)).toBe(false);
    for (let t = 362; t <= 720; t++) pursuit.track(runner, target, turn, t, false);
    runner.y += 0.5;
    pursuit.track(runner, target, turn, 721, false);
    expect(pursuit.stalled(runner, 722)).toBe(false);
    expect(pursuit.stalled(runner, 1200)).toBe(false);
  });

  it('runs straight down the avenue past a closer shopkeeper behind a wall', () => {
    const { runner, step, physics } = chase(30, -236, ZOMBIE_ZONE.x, ZOMBIE_ZONE.z);
    expect(physics.walkerClear(runner.x, 0, runner.z, ZOMBIE_ZONE.x, ZOMBIE_ZONE.z)).toBe(true);
    for (let i = 0; i < TICK_HZ; i++) step();
    expect(runner.x).toBeCloseTo(30);
    expect(runner.z).toBeCloseTo(-236 + zombieRunSpeed(1));
  });

  it('rounds the corner and comes through the front door to the Ocean Deco supply case', () => {
    const shop = SUPPLY_SITES[4];
    const { runner, step, physics } = chase(-7, -203, shop.x, shop.z);
    const wall = physics.raycast(-7, 1, -203, -1, 0, 0, 6);
    expect(wall).not.toBeNull();
    let rounded = false;
    for (let i = 0; i < 10 * TICK_HZ && !runner.biteAt; i++) {
      const { x, z } = runner;
      step();
      const dx = runner.x - x;
      const dz = runner.z - z;
      const distance = Math.hypot(dx, dz);
      if (distance > 0) {
        expect(physics.raycast(x, 1, z, dx / distance, 0, dz / distance, distance)).toBeNull();
        expect(distance).toBeLessThanOrEqual(zombieRunSpeed(1) / TICK_HZ + 1e-6);
      }
      if (runner.z < -207) rounded = true;
    }
    expect(rounded).toBe(true);
    expect(runner.biteAt).toBeGreaterThan(0);
  });

  it('looks for a way around even when a thin divider is already within bite range', () => {
    const { runner, step, physics } = chase(30, -217, 30, -216);
    physics.addBox(9001, { halfWidth: 1.5, halfHeight: 1, halfLength: 0.05 }, 30, -216.5, 0);
    let rounded = false;
    for (let i = 0; i < 3 * TICK_HZ && !runner.biteAt; i++) {
      step();
      if (Math.abs(runner.x - 30) > 1.5) rounded = true;
      if (!rounded) expect(runner.z).toBeLessThan(-216.5);
    }
    expect(rounded).toBe(true);
    expect(runner.biteAt).toBeGreaterThan(0);
  });

  it('drops a detour when a vehicle moves away', () => {
    const { runner, step, physics } = chase(30, -220, 30, -211);
    physics.addBox(9001, { halfWidth: 3, halfHeight: 1, halfLength: 1 }, 30, -218, 0);
    for (let i = 0; i < 10; i++) step();
    expect(runner.z).toBeLessThan(-219);
    expect(Math.abs(runner.x - 30)).toBeGreaterThan(0.5);
    physics.removeBox(9001);
    for (let i = 0; i < TICK_HZ; i++) step();
    expect(runner.z).toBeGreaterThan(-216);
    expect(Math.abs(runner.x - 30)).toBeLessThan(1);
  });

  it('abandons the shop entrance when the survivor runs back outside', () => {
    const { runner, step, player } = chase(-7, -203, -13, -203);
    for (let i = 0; i < 18; i++) step();
    expect(runner.z).toBeLessThan(-203);
    player.x = 0;
    player.z = runner.z;
    const { x, z } = runner;
    for (let i = 0; i < 10; i++) step();
    expect(runner.z).toBeCloseTo(z);
    expect(runner.x).toBeGreaterThan(x + 1.5);
  });
});
