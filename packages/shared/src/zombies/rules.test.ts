import { describe, expect, it } from 'vitest';
import { infectedStrain } from './infected';
import { TICK_HZ } from '../constants';
import { zombieCityStage, zombieRainAt, type ZombieCityState } from './city';
import { bodyFromLook, runnerShare, zombieTurnBudget, ZOMBIE_DAMAGE, zombieBite, zombieHealthScale, zombieMaxAlive, zombieSpawnEvery, zombieWalkSpeed, ZOMBIE_BREATHER_TICKS, ZOMBIE_COUNTDOWN_TICKS, ZOMBIE_LOOK, ZOMBIE_MAX_ALIVE, ZOMBIE_OVER_TICKS, ZOMBIE_POLICE_BODY, zombieBody, zombieLook, zombiesInWave, ZombieWaves } from './rules';
import { GUARD_LOOK, isGuardLook, officerBody, POLICE_LOOK } from '../net/codec';

/** Runs the waves with `alive` zombies on the street and everyone spawned at once dying as soon as it can. */
function play(waves: ZombieWaves, from: number, until: number, up = 1): { tick: number; alive: number; spawned: number; cleared: number[] } {
  let alive = 0;
  let spawned = 0;
  const cleared: number[] = [];
  let tick = from;
  for (; tick < until; tick++) {
    const s = waves.step(tick, alive, up, 1);
    alive += s.spawn;
    spawned += s.spawn;
    if (s.cleared) cleared.push(s.cleared);
    // The player kills everything on the street each tick.
    for (; alive > 0; alive--) waves.kill();
  }
  return { tick, alive, spawned, cleared };
}

describe('Zombie Survival waves', () => {
  it('waves grow, and runners come from wave 1, about one in five by wave 3', () => {
    expect(zombiesInWave(2)).toBeGreaterThan(zombiesInWave(1));
    expect(zombiesInWave(1000)).toBeGreaterThan(zombiesInWave(999));
    expect(runnerShare(1)).toBeGreaterThan(0);
    expect(runnerShare(1)).toBeLessThan(0.15);
    expect(runnerShare(3)).toBeCloseTo(0.2);
    expect(runnerShare(50)).toBe(0.4);
  });

  it('ramps hard: wave 5 is bigger, quicker, tougher and bites harder than wave 1', () => {
    expect(zombiesInWave(1)).toBe(48);
    expect(zombiesInWave(5)).toBe(144);
    expect(zombieSpawnEvery(5)).toBeLessThan(zombieSpawnEvery(1));
    expect(zombieSpawnEvery(100)).toBeGreaterThan(0);
    expect(zombieMaxAlive(1)).toBeLessThan(zombieMaxAlive(4));
    expect(zombieMaxAlive(100)).toBe(ZOMBIE_MAX_ALIVE);
    expect(zombieHealthScale(1)).toBe(1);
    expect(zombieHealthScale(5)).toBe(2);
    expect(zombieBite(1)).toBe(ZOMBIE_DAMAGE);
    expect(zombieBite(5)).toBeGreaterThan(ZOMBIE_DAMAGE * 1.5);
    expect(zombieBite(100)).toBe(30);
    expect(zombieWalkSpeed(5)).toBeGreaterThan(zombieWalkSpeed(1));
  });

  it('starts with groups of four and delivers all 48 solo arrivals in 12 batches when there is room', () => {
    const w = new ZombieWaves();
    w.start(0, 1);
    const start = ZOMBIE_COUNTDOWN_TICKS;
    expect(w.step(start, 0, 1, 1).spawn).toBe(4);
    expect(w.step(start + 20, 0, 1, 1).spawn).toBe(0);
    expect(w.step(start + 21, 0, 1, 1).spawn).toBe(4);
    expect(play(w, start + 22, start + 231).spawned).toBe(36);
    expect(w.step(start + 231, 0, 1, 1).spawn).toBe(4);
    expect(zombieMaxAlive(1)).toBe(36);
  });

  it('adds live slots every round until the shared room ceiling, without losing queued spawns', () => {
    expect(Array.from({ length: 11 }, (_, i) => zombieMaxAlive(i + 1))).toEqual([36, 44, 50, 52, 54, 56, 58, 60, 62, 64, 64]);
    for (let wave = 1; wave <= 12; wave++) {
      const w = new ZombieWaves();
      Object.assign(w, { phase: 'wave', wave, toSpawn: 10, batch: 5 });
      const limit = zombieMaxAlive(wave);
      expect(w.step(10, limit, 1, 1).spawn).toBe(0);
      expect(w.step(11, limit - 1, 1, 1).spawn).toBe(1);
      expect(w.toSpawn).toBe(9);
    }
  });

  it('adds eight per solo wave after eight and 25% per extra survivor without increasing late health or bites', () => {
    expect([1, 2, 4, 10].map((n) => zombiesInWave(1, n))).toEqual([48, 60, 84, 156]);
    expect([1, 2, 4, 10].map((n) => zombiesInWave(8, n))).toEqual([216, 270, 378, 702]);
    expect(zombieHealthScale(8)).toBe(2.75);
    for (const wave of [9, 10, 20, 100]) {
      expect(zombiesInWave(wave)).toBe(zombiesInWave(wave - 1) + 8);
      expect(zombiesInWave(wave, 4)).toBe(zombiesInWave(wave - 1, 4) + 14);
      expect(zombieHealthScale(wave)).toBe(zombieHealthScale(8));
      expect(zombieBite(wave)).toBe(30);
      expect(zombieTurnBudget(wave)).toBe(16);
    }
  });

  it('adds only dangerous specialists, keeps every uncommon slot and never duplicates a boss', () => {
    for (const [wave, specialists] of [[8, 20], [9, 21], [12, 22], [15, 24], [17, 25], [30, 25], [100, 25]] as const) {
      const slots = Array.from({ length: 100 }, (_, i) => infectedStrain(wave, i));
      const extras = slots.filter((strain, i) => i % 5 === 3 && strain !== 'ordinary');
      expect(extras).toHaveLength(specialists - 20);
      expect(extras.every((s) => ['vault', 'reeler', 'hitch', 'ram'].includes(s))).toBe(true);
      expect(slots.filter((s, i) => i % 5 === 2 && s !== 'ordinary')).toHaveLength(20);
      expect(slots.filter((s) => s === 'ordinary')).toHaveLength(100 - specialists - 20 - (wave % 6 === 0 ? 1 : 0));
      expect(slots.filter((s) => s === 'brute')).toHaveLength(wave % 5 ? 0 : 1);
      expect(slots.filter((s) => s === 'collector')).toHaveLength(wave % 6 ? 0 : 1);
    }
  });

  it('stays idle until someone joins, then counts down and brings wave 1', () => {
    const w = new ZombieWaves();
    expect(w.step(0, 0, 0, 0)).toEqual({ spawn: 0, cleared: 0 });
    expect(w.phase).toBe('idle');
    expect(w.start(10, 1)).toBe(true);
    expect(w.start(11, 1)).toBe(false);
    expect(w.phase).toBe('countdown');
    expect(w.step(10 + ZOMBIE_COUNTDOWN_TICKS - 1, 0, 1, 1).spawn).toBe(0);
    expect(w.phase).toBe('countdown');
    const first = w.step(10 + ZOMBIE_COUNTDOWN_TICKS, 0, 1, 1);
    expect(w.phase).toBe('wave');
    expect(first.spawn).toBeGreaterThan(0);
    expect(first.spawn + w.toSpawn).toBe(zombiesInWave(1));
  });

  it('spawns a whole wave over time, clears it, rests, and then brings a bigger one', () => {
    const w = new ZombieWaves();
    w.start(0, 1);
    const start = ZOMBIE_COUNTDOWN_TICKS;
    const r = play(w, 0, start + 300);
    expect(r.cleared[0]).toBe(1);
    expect(r.spawned).toBeGreaterThanOrEqual(zombiesInWave(1));
    const later = play(w, r.tick, r.tick + ZOMBIE_BREATHER_TICKS + 1100);
    expect(later.cleared[0]).toBe(2);
    expect(w.wave).toBeGreaterThanOrEqual(2);
  });

  it('never has more than the cap alive, and holds the rest of the wave back', () => {
    const w = new ZombieWaves();
    w.start(0, 1);
    let alive = 0;
    let peak = 0;
    // Nobody kills anything: a late wave is bigger than the cap.
    w.wave = 10;
    w.phase = 'breather';
    w.nextAt = 0;
    for (let t = 0; t < 2000; t++) {
      alive += w.step(t, alive, 1, 1).spawn;
      peak = Math.max(peak, alive);
    }
    expect(peak).toBe(ZOMBIE_MAX_ALIVE);
    expect(w.toSpawn).toBeGreaterThan(0);
  });

  it('ends when nobody is left up, records the game, and goes idle again after the result screen', () => {
    const w = new ZombieWaves();
    w.start(0, 2);
    play(w, 0, ZOMBIE_COUNTDOWN_TICKS + 100);
    expect(w.kills).toBeGreaterThan(0);
    const kills = w.kills;
    w.step(1000, 3, 0, 2);
    expect(w.phase).toBe('over');
    expect(w.results).toEqual([{ wave: 1, kills, players: 2 }]);
    w.step(1000 + ZOMBIE_OVER_TICKS - 1, 0, 0, 0);
    expect(w.phase).toBe('over');
    w.step(1000 + ZOMBIE_OVER_TICKS, 0, 0, 0);
    expect(w.phase).toBe('idle');
    expect(w.start(5000, 1)).toBe(true);
    expect(w.wave).toBe(1);
    expect(w.kills).toBe(0);
  });

  it('keeps the best five games, best wave first and kills as the tie-break', () => {
    const w = new ZombieWaves();
    let tick = 0;
    for (const [wave, kills] of [[2, 10], [5, 3], [5, 9], [1, 1], [3, 3], [4, 4], [2, 2]] as const) {
      w.start(tick, 1);
      w.wave = wave;
      w.kills = kills;
      w.phase = 'wave';
      w.step(tick, 0, 0, 1);
      tick += ZOMBIE_OVER_TICKS;
      w.step(tick, 0, 0, 0);
      tick++;
    }
    expect(w.results.map((r) => [r.wave, r.kills])).toEqual([[5, 9], [5, 3], [4, 4], [3, 3], [2, 10]]);
  });
});

describe('Harbor Key city clock', () => {
  function fight(wave: number, survivors: number) {
    const w = new ZombieWaves();
    w.start(0, survivors);
    w.wave = wave;
    w.step(ZOMBIE_COUNTDOWN_TICKS, 0, survivors, survivors);
    return w;
  }

  it.each([
    [2, 1, 72, 36, 'outbreak', 'evacuation'],
    [2, 4, 126, 63, 'outbreak', 'evacuation'],
    [5, 1, 144, 72, 'rolling-blackouts', 'grid-failure'],
    [5, 4, 252, 126, 'rolling-blackouts', 'grid-failure'],
    [8, 1, 216, 108, 'storm', 'isolation'],
    [8, 4, 378, 189, 'storm', 'isolation'],
    [8, 10, 702, 351, 'storm', 'isolation'],
  ] as const)('locks wave %i for %i survivors at %i and crosses at %i', (wave, players, quota, half, before, after) => {
    const w = fight(wave, players);
    expect(w.quota).toBe(quota);
    expect(zombieCityStage(wave, quota, half)).toBe(after);
    // Kills alone, elapsed time, a full street and a changed roster cannot advance the clock.
    for (let i = 0; i < quota; i++) w.kill();
    for (let i = 0; i < half - 1; i++) w.resolveScheduled();
    const tick = 90 * TICK_HZ;
    w.step(tick, ZOMBIE_MAX_ALIVE, 2, 2);
    expect(w).toMatchObject({ quota, resolved: half - 1, city: { stage: before } });
    const revision = w.revision;
    w.resolveScheduled();
    w.resolveScheduled();
    w.step(tick + 1, ZOMBIE_MAX_ALIVE, 2, 2);
    expect(w.city).toMatchObject({ stage: after, stageTick: tick + 1, runId: w.runId });
    expect(w.revision).toBe(revision + 1);
    const transition = w.city;
    w.resolveScheduled();
    w.step(tick + 2, ZOMBIE_MAX_ALIVE, 2, 2);
    expect(w.city).toBe(transition);
    expect(w.revision).toBe(revision + 1);
  });

  it('warns at 40%, including a single batch taking the grid down on the clearing tick', () => {
    const w = fight(5, 4);
    for (let i = 0; i < 100; i++) w.resolveScheduled();
    w.endTick(300, 10, 4);
    expect(w.blackoutWarningTick).toBeNull();
    w.resolveScheduled();
    w.endTick(301, 9, 4);
    expect(w.blackoutWarningTick).toBe(301);
    expect(w.city?.stage).toBe('rolling-blackouts');

    const fast = fight(5, 1);
    fast.toSpawn = 0;
    for (let i = 0; i < fast.quota; i++) fast.resolveScheduled();
    expect(fast.step(400, 0, 1, 1).cleared).toBe(5);
    expect(fast).toMatchObject({ blackoutWarningTick: 400, city: { stage: 'grid-failure', stageTick: 400 } });
    const city = fast.city;
    fast.step(400 + ZOMBIE_BREATHER_TICKS - 1, 0, 1, 1);
    expect(fast.phase).toBe('breather');
    expect(fast.city).toBe(city);
    fast.step(400 + ZOMBIE_BREATHER_TICKS, 0, 1, 1);
    expect(fast).toMatchObject({ wave: 6, resolved: 0, blackoutWarningTick: 400 });
    expect(fast.city).toBe(city);
  });

  it('gives a wipe priority over the warning, midpoint and clear, then resets before enrollment', () => {
    const w = fight(5, 1);
    const before = w.city;
    w.toSpawn = 0;
    for (let i = 0; i < w.quota; i++) w.resolveScheduled();
    expect(w.step(400, 0, 0, 1).cleared).toBe(0);
    expect(w.city).toBe(before);
    expect(w.blackoutWarningTick).toBeNull();
    expect(w.phase).toBe('over');
    const reset = 400 + ZOMBIE_OVER_TICKS;
    w.step(reset, 0, 0, 0);
    expect(w).toMatchObject({ phase: 'idle', city: null, resolved: 0, quota: 0 });
    w.start(reset + 1, 1);
    expect(w.city).toBeNull();
    w.step(w.nextAt, 0, 1, 1);
    expect(w.city).toMatchObject({ stage: 'outbreak', rainStart: 0, runId: before!.runId + 1 });
  });

  it('continues rain from a single byte at a fast transition and eases to persistent drizzle', () => {
    const w = fight(5, 1);
    const cut = ZOMBIE_COUNTDOWN_TICKS + 36 * TICK_HZ;
    const light = w.city!;
    expect(zombieRainAt(light, cut)).toBeCloseTo(0.2 * 0.352);
    for (let i = 0; i < 72; i++) w.resolveScheduled();
    w.endTick(cut, 1, 1);
    expect(w.city).toMatchObject({ stage: 'grid-failure', rainStart: 18 });
    expect(zombieRainAt(w.city!, cut - 1)).toBeCloseTo(18 / 255);
    expect(zombieRainAt(w.city!, cut + 45 * TICK_HZ)).toBeCloseTo((18 / 255 + 0.6) / 2);
    expect(zombieRainAt(w.city!, cut + 90 * TICK_HZ)).toBeCloseTo(0.6);
    const storm: ZombieCityState = { runId: 1, stage: 'storm', stageTick: cut, rainStart: 153 };
    expect(zombieRainAt(storm, cut + 45 * TICK_HZ)).toBeCloseTo(0.8);
    expect(zombieRainAt(storm, cut + 90 * TICK_HZ)).toBe(1);
    const drizzle: ZombieCityState = { ...storm, stage: 'isolation', rainStart: 255 };
    expect(zombieRainAt(drizzle, cut + 60 * TICK_HZ)).toBeCloseTo(0.56);
    expect(zombieRainAt(drizzle, cut + 120 * TICK_HZ)).toBeCloseTo(0.12);
    expect(zombieRainAt(drizzle, cut + 1000 * TICK_HZ)).toBeCloseTo(0.12);
  });
});

describe('zombie looks', () => {
  it('name the body: a street body as it was, an officer past ZOMBIE_POLICE_BODY, and back again', () => {
    for (const look of [0, 3, 14]) {
      const z = zombieLook(bodyFromLook(look));
      expect(z).toBeGreaterThanOrEqual(ZOMBIE_LOOK);
      expect(zombieBody(z)).toBe(look);
    }
    for (const n of [0, 1]) expect(zombieBody(zombieLook(bodyFromLook(POLICE_LOOK + n)))).toBe(ZOMBIE_POLICE_BODY + n);
    // A cash truck guard is an officer underneath: bitten, they rise in that body's officer form.
    for (const n of [0, 1]) {
      expect(isGuardLook(GUARD_LOOK + n)).toBe(true);
      expect(isGuardLook(POLICE_LOOK + n)).toBe(false);
      expect(officerBody(GUARD_LOOK + n)).toBe(n);
      expect(officerBody(POLICE_LOOK + n)).toBe(n);
      expect(zombieBody(zombieLook(bodyFromLook(GUARD_LOOK + n)))).toBe(ZOMBIE_POLICE_BODY + n);
    }
    expect(GUARD_LOOK).toBeLessThan(ZOMBIE_LOOK);
    // Every body fits the snapshot's one byte.
    expect(zombieLook(999)).toBeLessThanOrEqual(255);
  });
});
