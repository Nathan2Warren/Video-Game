import { describe, expect, it } from 'vitest';
import { TICK_HZ, ZOMBIE_CITY_STAGES, type InfectedRole } from '@game/shared';
import { dispatchCaption, inhale, nearestSleeper } from './harbor-radio';

const city = { runId: 5, stageTick: 120, rainStart: 0, baseline: false };

describe('Harbor Key dispatch', () => {
  it('never replays on a baseline, before the transition or after six seconds', () => {
    for (const stage of ZOMBIE_CITY_STAGES) {
      const current = { ...city, stage };
      expect(dispatchCaption(current, 119)).toBe('');
      expect(dispatchCaption(current, 121)).toContain('Radio');
      expect(dispatchCaption({ ...current, baseline: true }, 121)).toBe('');
      expect(dispatchCaption(current, 120 + 6 * TICK_HZ)).toBe('');
    }
  });

  it('keeps taps on the dispatch channel, cuts out at thunder and ends in static', () => {
    const at = (stage: typeof ZOMBIE_CITY_STAGES[number], s: number) =>
      dispatchCaption({ ...city, stage }, city.stageTick + s * TICK_HZ);
    expect(at('rolling-blackouts', 0.5)).toContain('taps');
    expect(at('rolling-blackouts', 2)).toContain('bus');
    expect(at('storm', 3)).toContain('taps');
    expect(at('storm', 4)).toBe('');
    expect(at('isolation', 0.5)).toContain('studio');
    expect(at('isolation', 2)).toContain('chair');
    expect(at('isolation', 3)).toContain('Static');
    expect(at('isolation', 300)).toBe('');
  });

  it('breathes only for the nearest live rest role within ten metres', () => {
    const ear = { x: 0, y: 0, z: 0, yaw: 0 };
    const body = { ...ear, id: 4, z: 10, health: 30, down: false };
    const role: InfectedRole = { id: 4, strain: 'sleeper', action: 'rest', until: 30, victim: 0, aim: 0 };
    expect(nearestSleeper([role], [body], ear, 29)).toBe(body);
    expect(nearestSleeper([role, { ...role, id: 8 }], [body, { ...body, id: 8, z: -3 }], ear, 29)?.id).toBe(8);
    for (const patch of [{ health: 0 }, { z: 10.01 }, { down: true }]) {
      expect(nearestSleeper([role], [{ ...body, ...patch }], ear, 29)).toBeUndefined();
    }
    expect(nearestSleeper([role], [], ear, 29)).toBeUndefined();
    expect(nearestSleeper([role], [body], ear, 30)).toBeUndefined();
    expect(nearestSleeper([{ ...role, action: 'rage' }], [body], ear, 29)).toBeUndefined();
    expect(nearestSleeper([{ ...role, strain: 'ram' }], [body], ear, 29)).toBeUndefined();
    expect(inhale(0.62)).toBeLessThan(inhale(0.9));
    expect(inhale(2)).toBe(0);
  });
});
