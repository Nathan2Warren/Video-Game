import { describe, expect, it } from 'vitest';
import { blastThrow, CAR_THROW_CARRY, CAR_THROW_MAX_LIFT, carThrow, throwAirTicks } from './knock-throw';
import { TICK_DT } from './constants';

describe('knock-throw', () => {
  const car = { x: 0, z: 0, yaw: 0, speed: 15, lateral: 0 };

  it('throws someone hit dead ahead along the car, up in a low arc', () => {
    const t = carThrow(car, 1, 0, -2.5);
    expect(t.vx).toBeCloseTo(0, 6);
    expect(t.vz).toBeCloseTo(-15 * CAR_THROW_CARRY, 2);
    expect(t.vy).toBeGreaterThan(2);
    expect(t.vy).toBeLessThanOrEqual(CAR_THROW_MAX_LIFT);
    // Up and back down at the speed it left with.
    expect(t.air * TICK_DT).toBeCloseTo((2 * t.vy) / 9.81, 1);
  });

  it('kicks someone struck at a corner off to that side, and follows a reversing car backwards', () => {
    // Yaw 0 faces -Z, so the car's right is +X.
    expect(carThrow(car, 1, 0.9, -2.5).vx).toBeGreaterThan(2);
    expect(carThrow(car, 1, -0.9, -2.5).vx).toBeLessThan(-2);
    expect(carThrow({ ...car, speed: -6 }, 1, 0, 2.5).vz).toBeGreaterThan(4);
  });

  it('caps the lift for a fast car, and a blast throws up in proportion to its push', () => {
    expect(carThrow({ ...car, speed: 40 }, 1, 0, -2.5).vy).toBe(CAR_THROW_MAX_LIFT);
    const b = blastThrow(3, -4);
    expect([b.vx, b.vz]).toEqual([3, -4]);
    expect(b.vy).toBeGreaterThan(3);
    expect(throwAirTicks(0)).toBe(0);
  });
});
