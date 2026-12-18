import { describe, expect, it } from 'vitest';
import { aimRay, AIM_HEIGHT, HEAD_Y, HIT_ZONES, HitZone, hitZone, meleeTarget, traceTargets, Weapon, WEAPONS, zonePoint } from '../combat';
import { flameTargets, rocketMeetsPerson } from '../rockets';
import { ZOMBIE_BRUTE_SIZE } from './rules';

const walker = { id: 1, x: 0, y: 0, z: -2, yaw: Math.PI };
const brute = { ...walker, bodySize: ZOMBIE_BRUTE_SIZE };
const level = (x: number, y: number) => ({ ox: x, oy: y, oz: 0, dx: 0, dy: 0, dz: -1 });

describe('Brute hit volumes', () => {
  it('lets a survivor shoot the head up close and the outer chest beyond a walker’s reach', () => {
    const up = aimRay(0, 0, 0, 0, Math.atan2(3.24 - AIM_HEIGHT, 2), AIM_HEIGHT, false, 0);
    expect(traceTargets(up, [brute], 5)).toMatchObject({ head: true });
    // Side shot through the head in its forward-leaning walk pose.
    const side = { ox: 3, oy: 3.3, oz: brute.z + 0.36, dx: -1, dy: 0, dz: 0 };
    expect(traceTargets(side, [brute], 5)).toMatchObject({ head: true });
    expect(traceTargets(level(0.65, 2.4), [brute], 5)).toMatchObject({ head: false });
    expect(traceTargets(level(0.65, 2.4), [walker], 5)).toBeNull();
    expect(traceTargets(level(0, HEAD_Y), [brute], 5)).toMatchObject({ head: false });
    expect(traceTargets(level(0, HEAD_Y), [walker], 5)).toMatchObject({ head: true });
    expect(traceTargets(level(0, 3.6), [brute], 5)).toBeNull();
  });

  it('moves the head down and forward with the crawler, and keeps aimed limb hits on their zones', () => {
    const crawling = { ...brute, stance: 2 };
    expect(traceTargets(level(0, 0.56), [crawling], 0.7)).toMatchObject({ head: true });
    expect(traceTargets(level(0, 3.24), [crawling], 5)).toBeNull();
    for (const target of [brute, crawling]) {
      for (let zone = 0 as HitZone; zone < HIT_ZONES; zone++) {
        const [x, y, z] = zonePoint(target, zone);
        expect(hitZone(target, x, y, z, zone === HitZone.Head)).toBe(zone);
      }
    }
  });

  it('keeps swings, flames and rockets in range at the edge of the larger body', () => {
    const bat = WEAPONS[Weapon.Bat]!;
    const rocket = { id: 2, shooter: 3, x: 0.65, y: 2.4, z: 0, dx: 0, dy: 0, dz: -1, tick: 0 };
    for (const target of [walker, brute]) {
      const swing = meleeTarget(0, 0, bat.range + 0.7 + target.z, 0, bat, [target]);
      const flames = flameTargets(0.65, 2.4, 0, 0, 0, 5, 0.05, [target], 3);
      const hit = rocketMeetsPerson(rocket, rocket, 5, [target], 3);
      expect(!!swing).toBe(target === brute);
      expect(!!hit).toBe(target === brute);
      expect(flames.length).toBe(target === brute ? 1 : 0);
    }
  });
});
