import { describe, expect, it } from 'vitest';
import { TICK_HZ, zombieRainAt, type ZombieCityStage } from '@game/shared';
import { StormClock, strikeAt } from './storm-clock';
import { RainCover } from './harbor-rain';

const at = (s: number) => 100 + s * TICK_HZ;
const stage = (stage: ZombieCityStage, baseline = false) => ({ stage, runId: 11, stageTick: 100, rainStart: 153, baseline });

describe('the storm over Harbor Key', () => {
  it('uses the live curve in breathers and resumes, holds results and returns to dry', () => {
    const a = new StormClock(), b = new StormClock();
    const storm = stage('storm');
    a.update(storm, 'wave', at(0));
    a.update(storm, 'breather', at(12.5));
    b.update(stage('storm', true), 'wave', at(12.5));
    expect(a.rain).toBe(0.8);
    expect(b.rain).toBe(a.rain);
    a.update(storm, 'over', at(24));
    expect(a.rain).toBe(0.8);
    expect(a.bolt).toBeUndefined();
    a.update(undefined, 'countdown', at(26));
    expect([a.cloud, a.wind, a.rain, a.flash]).toEqual([0, 0, 0, 0]);
    const next = { ...stage('isolation'), rainStart: 204 };
    a.update(next, 'wave', at(10));
    expect(a.rain).toBe(zombieRainAt(next, at(10)));
    a.update(next, 'wave', at(35));
    expect(a.rain).toBeCloseTo(0.12);
    expect(a.bolt).toBeUndefined();
  });

  it('rolls in while dry and rumbles only after the rolling blackout line', () => {
    const clock = new StormClock();
    const dry = { ...stage('evacuation'), rainStart: 0 };
    clock.update(dry, 'wave', at(10));
    expect(clock.rain).toBe(0);
    expect(clock.cloud).toBeCloseTo(0.335);
    const rolling = { ...stage('rolling-blackouts'), rainStart: 0 };
    clock.update(rolling, 'wave', at(4.9));
    expect(clock.rumble).toBe(false);
    clock.update(rolling, 'wave', at(5.5));
    expect(clock.rumble).toBe(true);
    clock.update(rolling, 'wave', at(5.7));
    expect(clock.rumble).toBe(false);
  });

  it('seeds identical bearing, shape, delay and timing across frame rates', () => {
    for (const kind of ['grid-failure', 'storm'] as const) {
      const city = stage(kind);
      const near = kind === 'storm';
      for (let i = 0; i < 80; i++) {
        const strike = strikeAt(city, i);
        expect(strikeAt({ ...city, baseline: true }, i)).toEqual(strike);
        const origin = at(near ? 2 + 15 * i : 12 + 30 * i);
        expect(strike.tick).toBeGreaterThanOrEqual(origin);
        expect(strike.tick).toBeLessThanOrEqual(origin + (i ? near ? 4 : 6 : 0) * TICK_HZ);
        expect(strike.thunder - strike.tick).toBeGreaterThanOrEqual((near ? 1 : 4) * TICK_HZ);
        expect(strike.thunder - strike.tick).toBeLessThanOrEqual((near ? 3 : 6) * TICK_HZ);
      }
    }
    const city = stage('storm');
    const a = new StormClock(), b = new StormClock();
    for (let t = at(0); t < at(2); t++) a.update(city, 'wave', t);
    a.update(city, 'wave', at(2));
    b.update(city, 'wave', at(2) + 1);
    expect(a.bolt).toEqual(b.bolt);
    expect(a.flash).toBe(1);
    for (const client of [a, b]) {
      client.update(city, 'wave', at(4));
      expect(client.thunder).toBe(true);
      client.update(city, 'wave', at(4) + 1);
      expect(client.thunder).toBe(false);
      expect(client.flash).toBe(0);
    }
  });

  it('skips strikes and delayed sound on recovery, during breaks and after a transition', () => {
    for (const baseline of [true, false]) {
      const clock = new StormClock();
      const city = stage('storm', baseline);
      clock.update(city, baseline ? 'wave' : 'breather', at(2.1));
      expect(clock.bolt).toBeUndefined();
      clock.update(city, 'wave', at(4));
      expect(clock.thunder).toBe(false);
      const next = strikeAt(city, 1);
      clock.update(city, 'wave', next.tick);
      expect(clock.bolt).toEqual(next);
      clock.update(stage('isolation'), 'wave', next.thunder);
      expect(clock.thunder).toBe(false);
      expect(clock.caption).toBe('');
    }
  });

  it('reuses cover probes, invalidates on damage or rebuilding and caps cold misses', () => {
    let roof = 6, probes = 0;
    const cover = new RainCover(() => { probes++; return roof; });
    cover.begin(2, 0);
    for (let i = 0; i < 1000; i++) expect(cover.at(1, 1)).toBe(6);
    expect(probes).toBe(1);
    for (let i = 0; i < 80; i++) cover.at(i, 2);
    expect(probes).toBe(6);
    roof = 0;
    cover.begin(2, 1);
    expect(cover.at(1, 1)).toBe(0);
    cover.invalidate();
    roof = 6;
    expect(cover.at(1, 1)).toBe(6);
  });
});
