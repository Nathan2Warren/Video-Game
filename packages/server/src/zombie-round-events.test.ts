import { beforeAll, expect, it, onTestFinished } from 'vitest';
import {
  CITY, TICK_DT, ZOMBIE_HIT_POINTS, ZOMBIE_KILL_POINTS, ZOMBIE_WAVE_POINTS, initPhysics,
  zombieRoundEvent, zombieWalkSpeed, zombiesInWave, type ZombieRoundEvent,
} from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

function fight(event: ZombieRoundEvent, crossing = false) {
  const room = new Room(CITY, { mode: crossing ? 'crossing' : 'zombies', peds: 0, traffic: 0 });
  onTestFinished(() => room.dispose());
  const id = room.addPlayer().id;
  room.step();
  const game = room.zombies, w = game.waves;
  const wave = Array.from({ length: 80 }, (_, i) => i + 1).find(n => zombieRoundEvent(n, w.runId) === event)!;
  expect(wave).toBeDefined();
  Object.assign(w, { phase: 'breather', wave: wave - 1, nextAt: room.tick });
  room.step();
  expect(w.event).toBe(crossing ? null : event);
  expect(w.quota).toBe(zombiesInWave(wave));
  return { room, id, game, w };
}

it('speeds up a Blood Moon chase and doubles hits, kills and clear points exactly once', () => {
  const { room, id, game, w } = fight('blood-moon');
  const victim = [...game.zombies.values()].find(z => z.strain === 'ordinary')!;
  // Isolate a walker on an open stretch and leave the wave active until the final kill.
  for (const z of game.zombies.values()) if (z !== victim) game.damage(z.id, z.health, room.tick);
  w.toSpawn = 0;
  const player = room.sim.players.get(id)!;
  Object.assign(victim, { runner: false, x: player.x + 6, y: player.y, z: player.z });
  const before = victim.x;
  room.step();
  expect(before - victim.x).toBeCloseTo(zombieWalkSpeed(w.wave) * 1.2 * TICK_DT, 4);
  const points = game.points(id), kills = w.kills;
  expect(game.damage(victim.id, 1, room.tick, id, 'body')).toBe(false);
  expect(game.points(id) - points).toBe(2 * ZOMBIE_HIT_POINTS);
  expect(game.damage(victim.id, victim.health, room.tick, id, 'body')).toBe(true);
  expect(w.kills).toBe(kills + 1);
  room.step();
  expect(w).toMatchObject({ phase: 'breather', event: null });
  expect(game.points(id) - points).toBe(2 * (2 * ZOMBIE_HIT_POINTS + ZOMBIE_KILL_POINTS.body + ZOMBIE_WAVE_POINTS * w.wave));
  w.nextAt = room.tick;
  room.step();
  const next = [...game.zombies.values()].find(z => z.health > 0)!;
  const balance = game.points(id);
  game.damage(next.id, 1, room.tick, id, 'body');
  expect(game.points(id) - balance).toBe(ZOMBIE_HIT_POINTS);
});

it('keeps normal survivors and Last Crossing on the same city clock without interrupting the rescue', () => {
  const { w } = fight('blood-moon', true);
  expect(w).toMatchObject({ wave: 2, event: null, city: { stage: 'outbreak' } });
});

it('fills ordinary slots with runners during a stampede without inflating the quota', () => {
  const { game, w } = fight('stampede');
  const spawned = [...game.zombies.values()];
  const ordinary = spawned.filter(z => z.strain === 'ordinary');
  expect(ordinary.length).toBeGreaterThan(0);
  expect(ordinary.every(z => z.runner)).toBe(true);
  expect(spawned.some(z => z.strain !== 'ordinary')).toBe(true);
  expect(spawned.length + w.toSpawn).toBe(w.quota);
  expect(spawned.length).toBeLessThanOrEqual(w.releaseLimit);
});
