import { Stance, TICK_DT, Weapon, WEAPONS } from '@game/shared';
import { clampPitch } from './input';

type View = { yaw: number; pitch: number };
type Point = readonly [round: number, up: number, side: number];
interface Pattern {
  /** Resting view displacement after each round, in milliradians. Interpolate between landmarks. */
  path: readonly Point[];
  /** Extra upward movement that settles before the next round. */
  kick: number;
  loopFrom?: number;
}

// Start with a short vertical run, then trace a different side-to-side path for each gun.
// The long magazine repeats its last section without a jump back to the opening rounds.
const patterns: Partial<Record<number, Pattern>> = {
  [Weapon.Carbine]: {
    kick: 6,
    path: [[1, 9, 0], [3, 33, 0], [6, 68, -11], [9, 86, -29], [14, 94, 22],
      [17, 91, 34], [22, 102, -24], [25, 97, -18], [30, 103, 26]],
  },
  [Weapon.Smg]: {
    kick: 4,
    path: [[1, 6, 0], [4, 22, 2], [8, 43, 19], [13, 57, -21], [16, 63, -26],
      [21, 68, 17], [24, 66, 13], [30, 74, -20]],
  },
  [Weapon.Lmg]: {
    kick: 9, loopFrom: 12,
    path: [[1, 12, 0], [3, 40, 0], [6, 78, 16], [9, 104, 24], [12, 113, -6],
      [16, 121, -42], [20, 118, -11], [25, 127, 43], [28, 120, 30], [32, 113, -6]],
  },
  [Weapon.Sidearm]: { kick: 12, path: [[1, 9, 0], [4, 32, -4], [8, 40, 9], [12, 46, -7]] },
  [Weapon.Shotgun]: { kick: 43, path: [[1, 20, 0]] },
  [Weapon.Rifle]: { kick: 34, path: [[1, 15, 0]] },
};

const smooth = (t: number): number => t * t * (3 - 2 * t);

/** One local player's view. The same clock drives fixed input samples and frames between them.
 * Only the change since the previous sample is applied, so mouse and touch input always add up. */
export class Recoil {
  private slot = -1;
  private round = 0;
  private last = 0;
  private hold = 0;
  private fromYaw = 0;
  private fromPitch = 0;
  private yaw = 0;
  private pitch = 0;
  private toYaw = 0;
  private toPitch = 0;
  private kick = 0;

  /** Called once after sending the input for a predicted shot, never per pellet or server echo. */
  shot(slot: number, tick: number, stance: number, sights: boolean): void {
    const family = WEAPONS[slot]?.family ?? slot;
    const pattern = patterns[family];
    if (!pattern || (family === Weapon.Rifle && sights)) return; // The scope already provides the kick.
    const { path, loopFrom } = pattern;
    const interval = WEAPONS[slot]!.interval;
    const continuing = this.slot === slot && tick - this.last <= interval + 2;
    this.round = continuing ? this.round + 1 : 1;
    const end = path[path.length - 1]![0];
    if (this.round > end) this.round = loopFrom === undefined ? end : loopFrom + 1;
    let i = 0;
    while (path[i]![0] < this.round) i++;
    const [n, up, side] = path[i]!;
    const [prev, y, x] = path[i - 1] ?? [0, 0, 0];
    const scale = 0.001 * (sights ? 0.8 : 1) * (stance === Stance.Prone ? 0.6 : stance === Stance.Crouch ? 0.8 : 1);
    this.slot = slot;
    this.last = tick;
    this.hold = Math.min(interval, 7) * TICK_DT;
    this.fromYaw = this.yaw;
    this.fromPitch = this.pitch;
    // Take one step along the path from the current view. Tapping again mid-recovery or
    // changing stance must not snap to an absolute point on a different curve.
    const step = scale / (n - prev);
    this.toYaw = Math.max(-0.05, Math.min(0.05, this.yaw + (side - x) * step));
    this.toPitch = Math.max(0, Math.min(0.13, this.pitch + (up - y) * step));
    this.kick = pattern.kick * scale;
  }

  apply(view: View, tick: number): void {
    if (this.slot < 0) return;
    const age = (tick - this.last) * TICK_DT;
    const recovery = 0.22 + Math.min(this.round, 10) * 0.018;
    if (age >= this.hold + recovery) return this.reset(view);
    const rise = smooth(Math.min(1, age / 0.04));
    const settle = 1 - smooth(Math.min(1, Math.max(0, (age - this.hold) / recovery)));
    const pulse = rise * (1 - smooth(Math.min(1, age / this.hold)));
    const yaw = (this.fromYaw + (this.toYaw - this.fromYaw) * rise) * settle;
    const pitch = (this.fromPitch + (this.toPitch - this.fromPitch) * rise) * settle + this.kick * pulse;
    view.yaw += yaw - this.yaw;
    const base = view.pitch - this.pitch;
    view.pitch = clampPitch(base + pitch);
    this.yaw = yaw;
    this.pitch = view.pitch - base;
  }

  reset(view: View): void {
    if (this.slot < 0) return;
    view.yaw -= this.yaw;
    view.pitch = clampPitch(view.pitch - this.pitch);
    this.yaw = this.pitch = 0;
    this.slot = -1;
  }
}
