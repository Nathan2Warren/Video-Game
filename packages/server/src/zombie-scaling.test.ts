import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CITY, initPhysics } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

describe('Zombie Survival squad scaling', () => {
  let room: Room;
  let first: number;

  beforeEach(() => {
    room = new Room(CITY, { mode: 'zombies', peds: 0, traffic: 0 });
    first = room.addPlayer().id;
    room.step();
  });
  afterEach(() => room.dispose());

  // Skip only the wait. The room still enrols survivors, places the batch and checks for a clear.
  function advance(): void {
    room.zombies.waves.nextAt = room.tick;
    room.step();
  }

  function clearWave(expected: number): void {
    const game = room.zombies;
    const before = game.waves.kills;
    for (let i = 0; i <= expected && game.waves.phase === 'wave'; i++) {
      for (const z of game.zombies.values()) if (z.health > 0) game.damage(z.id, z.health, room.tick);
      advance();
    }
    expect(game.waves.phase).toBe('breather');
    expect(game.waves.kills - before).toBe(expected);
  }

  it('counts a late arrival and a fallen teammate only when sizing the next wave', () => {
    const game = room.zombies;
    advance();
    expect(game.stateFor(first)).toMatchObject({ wave: 1, left: 24 });
    const second = room.addPlayer().id;
    room.step();
    expect(game.stateFor(second)).toMatchObject({ joined: true, wave: 1, left: 24 });
    clearWave(24);
    advance();
    expect(game.stateFor(first)).toMatchObject({ wave: 2, left: 45 });
    room.combat.hurt(second, 999, room.tick);
    room.step();
    expect(game.stateFor(second)).toMatchObject({ joined: false, wave: 2, left: 45 });
    clearWave(45);
    advance();
    expect(game.stateFor(first)).toMatchObject({ wave: 3, left: 48 });
    clearWave(48);
  });

  it('queues larger waves for four survivors while keeping 30 infected in wave eight on the street', () => {
    const game = room.zombies;
    for (let i = 0; i < 3; i++) room.addPlayer();
    Object.assign(game.waves, { phase: 'breather', wave: 7 });
    advance();
    expect(game.stateFor(first)).toMatchObject({ wave: 8, left: 189 });
    expect(game.waves.toSpawn).toBe(184); // Five in the opening batch.
    let peak = 0;
    for (let i = 0; i < 24; i++) {
      advance();
      peak = Math.max(peak, [...game.zombies.values()].filter((z) => z.health > 0).length);
    }
    expect(peak).toBe(30);
    expect(game.waves.toSpawn).toBe(159);
    clearWave(189);
    advance();
    expect(game.stateFor(first)).toMatchObject({ wave: 9, left: 196 });
    expect(game.waves.toSpawn).toBe(189); // Seven in the opening batch.
    clearWave(196);
  });
});
