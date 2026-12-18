import { describe, expect, it } from 'vitest';
import { Stance, Weapon, WEAPONS } from '@game/shared';
import { PITCH_LIMIT } from './input';
import { Recoil } from './recoil';

/** Capture the view sent for each shot. Extra frames between input ticks should have no effect. */
function burst(slot: number, rounds: number, frames = 1, stance: number = Stance.Stand, aiming = false) {
  const recoil = new Recoil();
  const view = { yaw: 0, pitch: 0 };
  const interval = WEAPONS[slot]!.interval;
  const shots = [];
  for (let i = 0; i < rounds; i++) {
    const tick = interval * i;
    shots.push({ ...view });
    recoil.shot(slot, tick, stance, aiming);
    for (let j = 1; j <= interval * frames; j++) recoil.apply(view, tick + j / frames);
  }
  return { recoil, view, shots, tick: rounds * interval };
}

describe('handheld recoil', () => {
  it.each([Weapon.Carbine, Weapon.Smg, Weapon.Lmg])('starts true, climbs and changes direction for gun %i', (slot) => {
    const { shots } = burst(slot, 30);
    expect(shots[0]).toEqual({ yaw: 0, pitch: 0 });
    expect(shots[1]!.pitch).toBeGreaterThan(0);
    expect(shots[5]!.pitch).toBeGreaterThan(shots[1]!.pitch);
    expect(shots.some(s => s.yaw > 0.005)).toBe(true);
    expect(shots.some(s => s.yaw < -0.005)).toBe(true);
    for (const [i, s] of burst(slot, 30, 5).shots.entries()) {
      expect(s.pitch).toBeCloseTo(shots[i]!.pitch, 10);
      expect(s.yaw).toBeCloseTo(shots[i]!.yaw, 10);
    }
  });

  it('keeps a full belt bounded and loops without snapping to the opening view', () => {
    const { shots } = burst(Weapon.Lmg, 100);
    for (const s of shots.slice(12)) {
      expect(s.pitch).toBeGreaterThan(0.09);
      expect(s.pitch).toBeLessThan(0.14);
      expect(Math.abs(s.yaw)).toBeLessThan(0.05);
    }
  });

  it('lets the player steer against the climb and preserves that input after settling', () => {
    const { recoil, view, tick } = burst(Weapon.Carbine, 9);
    const correction = { pitch: -view.pitch, yaw: -view.yaw };
    view.pitch += correction.pitch;
    view.yaw += correction.yaw;
    recoil.apply(view, tick);
    expect(view.pitch).toBeCloseTo(0);
    expect(view.yaw).toBeCloseTo(0);
    recoil.apply(view, tick + 30);
    expect(view).toEqual(correction);
    recoil.shot(Weapon.Carbine, tick + 30, 0, false);
    recoil.apply(view, tick + 33);
    expect(view.yaw).toBeCloseTo(correction.yaw);
    expect(view.pitch - correction.pitch).toBeCloseTo(burst(Weapon.Carbine, 1).view.pitch);
  });

  it('does not kick down when resuming a burst partway through recovery', () => {
    const { recoil, view, tick } = burst(Weapon.Carbine, 10);
    recoil.apply(view, tick + 4);
    const before = view.pitch;
    recoil.shot(Weapon.Carbine, tick + 4, Stance.Stand, false);
    recoil.apply(view, tick + 5);
    expect(view.pitch).toBeGreaterThan(before);
  });

  it('reduces the lift when aiming or taking a lower stance', () => {
    const rise = (stance: number, sights = false) => burst(Weapon.Carbine, 6, 1, stance, sights).view.pitch;
    expect(rise(Stance.Stand, true)).toBeLessThan(rise(Stance.Stand));
    expect(rise(Stance.Crouch)).toBeLessThan(rise(Stance.Stand));
    expect(rise(Stance.Prone)).toBeLessThan(rise(Stance.Crouch));
  });

  it.each([Weapon.Sidearm, Weapon.Shotgun, Weapon.Rifle])('kicks and settles after a single shot for gun %i', (slot) => {
    const recoil = new Recoil();
    const view = { yaw: 0, pitch: 0 };
    recoil.shot(slot, 1, Stance.Stand, false);
    recoil.apply(view, 2);
    expect(view.pitch).toBeGreaterThan(0);
    recoil.apply(view, 31);
    expect(view).toEqual({ pitch: 0, yaw: 0 });
  });

  it('leaves scoped rifle feedback and unrelated equipment alone', () => {
    const recoil = new Recoil();
    const view = { yaw: 0, pitch: 0 };
    for (const slot of [Weapon.Rifle, Weapon.Launcher, Weapon.Fists]) {
      recoil.shot(slot, 1, Stance.Stand, true);
      recoil.apply(view, 2);
      expect(view).toEqual({ pitch: 0, yaw: 0 });
    }
  });

  it('removes only the movement that fit below the pitch limit on a camera change', () => {
    const recoil = new Recoil();
    const view = { yaw: 1, pitch: PITCH_LIMIT - 0.001 };
    recoil.shot(Weapon.Shotgun, 0, Stance.Stand, false);
    recoil.apply(view, 2);
    expect(view.pitch).toBe(PITCH_LIMIT);
    recoil.reset(view);
    recoil.apply(view, 20);
    expect(view).toEqual({ yaw: 1, pitch: PITCH_LIMIT - 0.001 });
  });
});
