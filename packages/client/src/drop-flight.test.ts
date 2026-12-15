import { describe, expect, it } from 'vitest';
import { DROP_EXPIRY, DROP_FLIGHT, DROP_NOISE, DROP_RETRY, dropSite, TICK_HZ } from '@game/shared';
import { deliveryPose, deliveryText } from './drop-flight';

const flight = { site: 1, landsAt: 500, landed: false, opened: false, rerouted: false };
const ground = { ...flight, landed: true };
const site = dropSite(flight.site)!;
const text = (d: typeof flight, relative: number) => deliveryText(d, d.landsAt + relative, site.x, site.z + 40, 0);

describe('supply drop presentation clock', () => {
  it('announces the current bearing and new timer on diversion', () => {
    expect(text(flight, -DROP_FLIGHT)).toContain('40 m · ETA 12s');
    expect(text({ ...flight, rerouted: true }, -DROP_RETRY)).toContain('diverted · ↑ 40 m · ETA 6s');
    expect(text(ground, 0)).toContain('Beacon 15s');
    expect(text(ground, DROP_EXPIRY - 1)).toContain('Expires in 1s');
  });

  it('arrests horizontal travel before lowering the load, then climbs out', () => {
    const pose = (seconds: number) => deliveryPose(seconds >= 0 ? ground : flight, flight.landsAt + seconds * TICK_HZ, false);
    expect(pose(-12).heli!.id).toBeGreaterThan(65535);
    expect(pose(-12).heli!.z - site.z).toBeGreaterThan(90);
    expect(pose(-6).heli!.z).toBeCloseTo(site.z);
    expect(pose(-3).y).toBeCloseTo(pose(-6).y / 2);
    expect(pose(0)).toMatchObject({ x: site.x, y: 0, z: site.z, noise: true });
    expect(pose(3).heli!.y).toBeGreaterThan(pose(0).heli!.y);
    expect(pose(6).heli).toBeUndefined();
  });

  it('resumes the remaining beacon time even after a claim and honors steady lights without silencing it', () => {
    const secured = { ...ground, opened: true };
    const last = ground.landsAt + DROP_NOISE;
    const sample = last - TICK_HZ / 2;
    expect(deliveryPose(secured, sample, false).pulse).toBeLessThan(0.3);
    expect(deliveryPose(secured, sample, true)).toMatchObject({ noise: true, pulse: 1, heli: undefined });
    expect(deliveryPose(secured, last, false).noise).toBe(false);
    expect(text(secured, DROP_NOISE)).toBe('');
    expect(deliveryPose(flight, ground.landsAt + 2, false).noise).toBe(false);
  });
});
