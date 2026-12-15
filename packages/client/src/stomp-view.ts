import { STOMP_DOG_DISTANCE, STOMP_IMPACT_TICKS, STOMP_TICKS, TICK_DT } from '@game/shared';

/** Local choreography from the server's start event. The pose and camera sample the same clock, in seconds. */
export const STOMP_SECONDS = STOMP_TICKS * TICK_DT;
/** When the server kills the dog, s into it. The boot lands a hair sooner, so the burst (which arrives with the kill) follows it. */
export const STOMP_KILL_SECONDS = STOMP_IMPACT_TICKS * TICK_DT;
export const STOMP_CONTACT = STOMP_KILL_SECONDS - 0.04;

export const BEATS = {
  brace: 0.32,
  lift: 0.41,
  poise: 0.65,
  slam: STOMP_CONTACT - 0.13,
  settle: STOMP_KILL_SECONDS + 0.18,
  release: 1.15,
  plant: STOMP_SECONDS - 0.1,
} as const;

const clamp01 = (x: number): number => Math.max(0, Math.min(1, x));
const span = (t: number, from: number, to: number): number => clamp01((t - from) / (to - from));
const mix = (a: number, b: number, k: number): number => a + (b - a) * k;

function ramp(t: number, from: number, to: number): number {
  const k = span(t, from, to);
  return k * k * (3 - 2 * k);
}

/** Keep the pose in control through the return step, then blend the last few centimetres into the clip. */
export function poseWeight(t: number): number {
  return ramp(t, 0, 0.2) * (1 - ramp(t, BEATS.plant - 0.06, STOMP_SECONDS));
}

export function gripWeight(t: number): number {
  return ramp(t, 0.05, BEATS.brace) * (1 - ramp(t, BEATS.lift - 0.04, BEATS.poise));
}

// Measured on the skinned pit bull in the head-down part of 'eat'. Its crown extends well past
// the head bone. Place the ball of the foot (9 cm ahead of the ankle) over the visible crown.
const ANKLE_FORWARD = STOMP_DOG_DISTANCE - 0.72 - 0.09;

/** Right ankle relative to its standing position. The heel leads on the way up, the toe clears on the way back. */
export function bootGoal(t: number) {
  const rise = ramp(t, BEATS.lift, BEATS.poise);
  const extend = ramp(t, BEATS.lift + 0.07, BEATS.slam);
  const strike = span(t, BEATS.slam, STOMP_CONTACT) ** 2;
  // Hold contact briefly while the interpolated dog catches up with the impact event.
  const press = ramp(t, STOMP_KILL_SECONDS + 0.055, BEATS.settle);
  const back = ramp(t, BEATS.release, BEATS.plant);
  const tuck = rise - extend;
  const step = 4 * back * (1 - back);
  return {
    fwd: ANKLE_FORWARD * (extend - back) + 0.18 * (extend - strike) + 0.08 * tuck,
    up: 0.1 + 0.7 * rise - 0.41 * strike - 0.26 * press + 0.19 * step - 0.03 * back,
    right: 0.1 + 0.08 * tuck - 0.11 * (extend - back) + 0.06 * step,
    pitch: -0.56 * tuck + 0.09 * (extend - strike) + 0.14 * step,
  };
}

/** Drop into the brace, load the left leg, then let the hips follow the foot down and the shoulders follow the hips. */
export function stompBody(t: number) {
  const brace = ramp(t, 0, BEATS.brace) - ramp(t, BEATS.lift - 0.04, BEATS.poise);
  const load = ramp(t, BEATS.brace, BEATS.poise) - ramp(t, BEATS.slam, STOMP_CONTACT + 0.05);
  const drive = ramp(t, BEATS.slam - 0.04, STOMP_CONTACT + 0.06) - ramp(t, BEATS.release - 0.05, BEATS.plant);
  const follow = ramp(t, BEATS.slam, STOMP_CONTACT + 0.1) - ramp(t, BEATS.release, BEATS.plant);
  const returnStep = ramp(t, BEATS.release - 0.06, BEATS.release + 0.1) - ramp(t, BEATS.release + 0.1, BEATS.plant);
  return {
    drop: 0.29 * brace + 0.035 * load + 0.18 * drive + 0.045 * returnStep,
    forward: -0.065 * brace - 0.035 * load + 0.07 * drive,
    right: -0.09 * load + 0.025 * drive - 0.06 * returnStep,
    lean: 1.21 * brace - 0.035 * load + 0.68 * follow,
    twist: 0.3 * load - 0.16 * follow,
    swing: load - 0.64 * follow,
  };
}

type Vec = readonly [number, number, number];
// Stay wide enough to read the silhouette at the top, then follow the drop in a single low tracking shot.
const WIDE = { eye: [1.7, 1.1, -0.58], look: [0, 0.59, 0.43] } as const;
const HIGH = { eye: [1.88, 0.8, 0.22], look: [0, 0.87, 0.4] } as const;
const LOW = { eye: [1.24, 0.47, 0.59], look: [0, 0.46, 0.37] } as const;

/** How much of the camera is the cut's (1) and how much is the player's own (0): cut in fast, a longer ease back. */
export function shotWeight(t: number): number {
  if (t < 0 || t > STOMP_SECONDS) return 0;
  return ramp(t, 0, 0.28) * (1 - ramp(t, BEATS.release, STOMP_SECONDS));
}

export interface Shot {
  /** Right, up and forward from the stomper's feet. */
  eye: [number, number, number];
  look: [number, number, number];
  weight: number;
}

/** The camera for `t` seconds into a stomp. */
export function stompShot(t: number): Shot {
  const slide = ramp(t, 0.27, BEATS.poise) - ramp(t, BEATS.release, STOMP_SECONDS);
  const push = ramp(t, BEATS.poise + 0.03, STOMP_CONTACT + 0.035) - ramp(t, BEATS.settle, STOMP_SECONDS);
  const track = (wide: Vec, high: Vec, low: Vec): [number, number, number] => {
    const axis = (i: 0 | 1 | 2) => mix(mix(wide[i], high[i], slide), low[i], push);
    return [axis(0), axis(1), axis(2)];
  };
  const eye = track(WIDE.eye, HIGH.eye, LOW.eye);
  const look = track(WIDE.look, HIGH.look, LOW.look);
  // One downward kick and a smaller rebound, independent of frame rate or compass direction.
  const phase = span(t, STOMP_CONTACT, STOMP_CONTACT + 0.22);
  const kick = Math.sin(phase * 2 * Math.PI) * (1 - phase) ** 2;
  eye[1] -= 0.09 * kick;
  look[1] -= 0.13 * kick;
  return { eye, look, weight: shotWeight(t) };
}

/** Who is stomping, and how far into it they are. */
export class StompDirector {
  private readonly active = new Map<number, { dog: number; t: number }>();
  /** Stomps that reached the boot's contact, drained by `takeLanded` (the thud and the first spray). */
  private landed: number[] = [];

  /** `player` began stomping `dog` (the server's word). */
  start(player: number, dog: number): void {
    this.active.set(player, { dog, t: 0 });
  }

  has(player: number): boolean {
    return this.active.has(player);
  }

  /** The dog `player` is stomping, or 0. */
  dogOf(player: number): number {
    return this.active.get(player)?.dog ?? 0;
  }

  /** Seconds into `player`'s stomp, or null when they aren't stomping. */
  timeOf(player: number): number | null {
    return this.active.get(player)?.t ?? null;
  }

  /** Who is stomping now. */
  get players(): IterableIterator<number> {
    return this.active.keys();
  }

  get size(): number {
    return this.active.size;
  }

  /** For screenshots and tests: every stomp is held at this many seconds in (not aging) while set. */
  hold: number | null = null;

  /** Ages every stomp by `dt`; the finished ones are dropped. */
  update(dt: number): void {
    if (this.hold !== null) {
      for (const s of this.active.values()) s.t = this.hold;
      return;
    }
    for (const [id, s] of this.active) {
      const was = s.t;
      s.t += dt;
      if (was < STOMP_CONTACT && s.t >= STOMP_CONTACT) this.landed.push(id);
      if (s.t > STOMP_SECONDS) this.active.delete(id);
    }
  }

  /** Stompers whose boot came down since the last call. */
  takeLanded(): number[] {
    const out = this.landed;
    this.landed = [];
    return out;
  }

  /** Someone left, or the world went: forget them. */
  remove(player: number): void {
    this.active.delete(player);
  }

  clear(): void {
    this.active.clear();
    this.landed = [];
  }
}
