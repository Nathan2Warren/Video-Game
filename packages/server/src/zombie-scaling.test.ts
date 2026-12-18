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
    let calls = 0;
    for (let i = 0; i <= expected && game.waves.phase === 'wave'; i++) {
      for (const z of game.zombies.values()) if (z.health > 0) {
        if (z.strain === 'boomer') calls++;
        game.damage(z.id, z.health, room.tick);
      }
      advance();
    }
    expect(game.waves.phase).toBe('breather');
    expect(game.waves.resolved).toBe(expected);
    expect(game.waves.kills - before).toBe(expected + 5 * calls);
  }

  it('counts a late arrival and a fallen teammate only when sizing the next wave', () => {
    const game = room.zombies;
    advance();
    expect(game.stateFor(first)).toMatchObject({ wave: 1, left: 72 });
    const second = room.addPlayer().id;
    room.step();
    expect(game.stateFor(second)).toMatchObject({ joined: true, wave: 1, left: 72 });
    clearWave(72);
    advance();
    expect(game.stateFor(first)).toMatchObject({ wave: 2, left: 135 });
    room.combat.hurt(second, 999, room.tick);
    room.step();
    expect(game.stateFor(second)).toMatchObject({ joined: false, wave: 2, left: 135 });
    clearWave(135);
    advance();
    expect(game.stateFor(first)).toMatchObject({ wave: 3, left: 144 });
    clearWave(144);
  });

  it('holds the wave-two quota and stage across a resume, departure and late join', () => {
    const game = room.zombies;
    const second = room.addPlayer().id;
    advance();
    clearWave(90);
    advance();
    const baseline = game.waves.city;
    room.resetConnection(first);
    room.removePlayer(second);
    room.step();
    expect(game.waves.city).toBe(baseline);
    expect(game.waves.quota).toBe(135);
    for (let batch = 0; batch < 23; batch++) {
      for (const z of game.zombies.values()) if (z.health > 0) game.damage(z.id, z.health, room.tick);
      advance();
      if (batch === 21) expect(game.waves.city).toBe(baseline); // 66 of 135, above the solo midpoint.
    }
    expect(game.waves).toMatchObject({ resolved: 69, city: { stage: 'evacuation' } });
    const evacuation = game.waves.city;
    const late = room.addPlayer().id;
    room.resetConnection(first);
    room.step();
    expect(game.isPlaying(late)).toBe(true);
    expect(game.waves.city).toBe(evacuation);
    expect(game.waves.quota).toBe(135);
  });

  it('sends the rain byte only for a transition or a joining socket, including on resume', () => {
    const game = room.zombies;
    const flush = () => {
      const sent = new Map<number, ReturnType<typeof game.stateFor>>();
      game.flush(room.players.keys(), (id, msg) => sent.set(id, msg));
      return sent;
    };
    expect(flush().get(first)?.city).toBeUndefined();
    advance();
    const start = flush().get(first)!.city!;
    expect(start).toMatchObject({ stage: 'outbreak', baseline: false, rainStart: 0, stageTick: room.tick });
    expect(flush().size).toBe(0);
    const second = room.addPlayer().id;
    room.step();
    const joined = flush();
    expect(joined.get(first)?.city).toBeUndefined();
    expect(joined.get(second)?.city).toEqual({ ...start, baseline: true });
    room.resetConnection(first);
    const resumed = flush();
    expect([...resumed.keys()]).toEqual([first]);
    expect(resumed.get(first)?.city).toEqual({ ...start, baseline: true });
    expect(flush().size).toBe(0);
  });

  it('queues larger waves for four survivors while keeping 30 infected in wave eight on the street', () => {
    const game = room.zombies;
    for (let i = 0; i < 3; i++) room.addPlayer();
    Object.assign(game.waves, { phase: 'breather', wave: 7 });
    advance();
    expect(game.stateFor(first)).toMatchObject({ wave: 8, left: 567 });
    expect(game.waves.toSpawn).toBe(562); // Five in the opening batch.
    let peak = 0;
    for (let i = 0; i < 24; i++) {
      advance();
      peak = Math.max(peak, [...game.zombies.values()].filter((z) => z.health > 0).length);
    }
    expect(peak).toBe(30);
    expect(game.waves.toSpawn).toBe(537);
    clearWave(567);
    advance();
    expect(game.stateFor(first)).toMatchObject({ wave: 9, left: 588 });
    expect(game.waves.toSpawn).toBe(581); // Seven in the opening batch.
    clearWave(588);
  });
});
