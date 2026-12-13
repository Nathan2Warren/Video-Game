import { carVelocity } from './bail';
import { TICK_DT, TICK_HZ } from './constants';
import type { VehicleState } from './vehicle';

/**
 * Knocked flying (a car hit, a blast): the body leaves the ground in a low arc, carried over the car that hit it, and
 * slides to a stop where it lands. The server moves the person along this arc (players as a thrown fall, fall.ts
 * isThrown; pedestrians and officers as a slide with no friction for the air time, knockback.ts), and the clients'
 * ragdolls are steered along it, so the body gets up where it came down rather than being pulled back to where it
 * was hit (the slide on the ground used to be stopped by the car's own body, a few metres from the hit).
 */

/** The share of the car's velocity a person it hits is thrown with (horizontal). */
export const CAR_THROW_CARRY = 0.8;
/** Upward speed per m/s of the hit, and its cap: a low arc over the bonnet, not a launch. */
export const CAR_THROW_LIFT = 0.2;
export const CAR_THROW_MAX_LIFT = 4.5;
/** Sideways kick per m/s of the hit for someone struck at a corner, away from the car's centreline. */
export const CAR_THROW_SIDE = 0.25;
/** A blast's upward throw per m/s of its knockback (the ragdolls go up at about 40 degrees). */
export const BLAST_THROW_LIFT = 0.9;

/**
 * A knocked-down body lies this long after it stops moving before it gets up (never sooner than KNOCKDOWN_TICKS after
 * the hit): a long throw keeps them down until it's over, so nobody stands up mid-slide. The clients' ragdolls wait for
 * the same stillness before they start the get-up.
 */
export const THROW_LIE_TICKS = Math.round(1.2 * TICK_HZ);

const GRAVITY = 9.81;

/** A throw: horizontal velocity, the upward speed it leaves with (m/s, on the wire's centimetre grid) and its ticks in the air. */
export interface KnockThrow {
  vx: number;
  vz: number;
  vy: number;
  air: number;
}

/** Ticks a body thrown up at `vy` m/s spends in the air before it is back down at the height it left from. */
export const throwAirTicks = (vy: number): number => (vy > 0 ? Math.ceil((2 * vy) / GRAVITY / TICK_DT) : 0);

const round = (v: number): number => Math.round(v * 100) / 100;

/**
 * The throw for a person at (x, z) hit by car `v` (`halfWidth` its half width, m): most of the car's velocity, a kick
 * away from its centreline when struck off-centre, and a lift that grows with the speed.
 */
export function carThrow(v: Pick<VehicleState, 'x' | 'z' | 'yaw' | 'speed' | 'lateral'>, halfWidth: number, x: number, z: number): KnockThrow {
  const car = carVelocity(v);
  const speed = Math.hypot(car.vx, car.vz);
  // The car's right is (cos yaw, -sin yaw); how far off its centreline they stood, as a share of its half width.
  const rx = Math.cos(v.yaw);
  const rz = -Math.sin(v.yaw);
  const off = Math.max(-1, Math.min(1, ((x - v.x) * rx + (z - v.z) * rz) / Math.max(0.1, halfWidth)));
  const side = off * CAR_THROW_SIDE * speed;
  const vy = round(Math.min(CAR_THROW_MAX_LIFT, speed * CAR_THROW_LIFT));
  return { vx: round(car.vx * CAR_THROW_CARRY + rx * side), vz: round(car.vz * CAR_THROW_CARRY + rz * side), vy, air: throwAirTicks(vy) };
}

/** The throw for a blast's knockback (kvx, kvz): the same along the ground, and up in proportion. */
export function blastThrow(kvx: number, kvz: number): KnockThrow {
  const vy = round(Math.hypot(kvx, kvz) * BLAST_THROW_LIFT);
  return { vx: round(kvx), vz: round(kvz), vy, air: throwAirTicks(vy) };
}
