import {
  DROP_EXPIRY, DROP_FLIGHT, DROP_NOISE, DROP_RETRY, dropSite, TICK_HZ, type DropState, type HeliSnapshot,
} from '@game/shared';
import { bearingArrow } from './zombie-ui';

const sat = (n: number) => Math.min(1, Math.max(0, n));
const smooth = (n: number) => n * n * (3 - 2 * n);

export function deliveryText(d: DropState, tick: number, x: number, z: number, yaw: number): string {
  const at = dropSite(d.site)!;
  const dx = at.x - x, dz = at.z - z;
  const seconds = (until: number) => Math.max(0, Math.ceil((until - tick) / TICK_HZ)) + 's';
  const where = bearingArrow(dx, dz, yaw) + ' ' + Math.round(Math.hypot(dx, dz)) + ' m';
  if (!d.landed) return (d.rerouted ? 'Drop diverted' : 'Supply drop') + ' · ' + where + ' · ETA ' + seconds(d.landsAt);
  if (tick < d.landsAt + DROP_NOISE) {
    return (d.opened ? 'Secured' : 'Drop') + ' · ' + where + ' · Beacon ' + seconds(d.landsAt + DROP_NOISE);
  }
  return d.opened ? '' : 'Drop · ' + where + ' · Expires in ' + seconds(d.landsAt + DROP_EXPIRY);
}

/** Presentation clocks are functions of replicated time. Resume in progress, including quiet crates. */
export function deliveryPose(d: DropState, tick: number, steady: boolean) {
  const at = dropSite(d.site)!;
  const age = (tick - d.landsAt) / TICK_HZ;
  const flight = (d.rerouted ? DROP_RETRY : DROP_FLIGHT) / TICK_HZ;
  const remaining = sat(-age / flight);
  // Decelerate into a hover, pay out the winch, then reel in and climb out to sea.
  const approach = sat((remaining - 0.5) * 2);
  const leave = d.landed ? sat((age - 1) / 5) : 0;
  const offset = (d.rerouted ? 38 : 105) * approach ** 2 - 112 * leave ** 2;
  const height = 18 + 10 * approach ** 2 + 14 * leave;
  const heli: HeliSnapshot | undefined = leave >= 1 ? undefined : {
    // Outside the network ID range. The rotor mixer also uses this as a nonnegative audio offset.
    id: 100000, x: at.x, y: height, z: at.z + offset, yaw: 0, pitch: 0.14 * leave - 0.06 * approach,
    roll: 0.025 * Math.sin(age * 1.4), health: 1, light: 0, down: false,
  };
  const lift = d.landed ? 0 : smooth(sat(remaining * 2));
  const y = (height - 3.6) * lift;
  const noise = d.landed && age >= 0 && tick < d.landsAt + DROP_NOISE;
  const pulse = steady || !noise ? 1 : 0.24 + 0.76 * Math.cos(Math.PI * age) ** 8;
  return { heli, noise, pulse, x: at.x + lift * 0.17 * Math.sin(age * 1.6), y,
    z: at.z + (d.landed ? 0 : offset + lift * 0.22 * Math.sin(age * 1.95)) };
}
