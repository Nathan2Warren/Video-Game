import { knockableProps, MAINLAND, PropKind, VehicleModel } from '@game/shared';

/**
 * The crash bot's run at the café (perf/bots.ts): where it turns in, the gap it aims through, and when traffic is in
 * the way. Shared by the server perf, the rooms perf and the client soak's crash bot.
 */
const cafe = MAINLAND.buildings.find((b) => b.id === 'cafe')!;
const car = MAINLAND.vehicles[0]!;
/**
 * Drive up the avenue towards the cross street, then run in at the café's south face. The turn starts 19 m short of
 * the face: from 11 m the car swung wide at 16 m/s into the traffic signal on the corner, which since signals became
 * solid (#292) folds over and leaves the car 40% of its speed, too slow to break the café (the soak's crash bot failed).
 * 1.7 m left of the lane's centre (the Humvee is 2.3 m wide), so it passes the signal on the near corner of the cross
 * street with half a metre to spare.
 */
/**
 * The crash bot drives a Humvee, parked on the lane just behind SWING (the perf servers park it: startGameServer's carAt,
 * CAR_AT). A building front takes momentum from a car since #514: a 1450 kg car must hit the café at about 17 m/s square
 * on to break it and the bot's slanted run only reaches 13 to 17, so it stopped dead at the wall about half the time; the
 * 2700 kg Humvee breaks it from about 9 m/s and always has that. The perf measures the tick and the collapse, not the walls.
 */
export const CRASH_CAR = { x: car.x - 1.7, z: cafe.z + cafe.d / 2 + 22, yaw: 0, model: VehicleModel.Humvee };
export const SWING = { x: car.x - 1.7, z: cafe.z + cafe.d / 2 + 19 };
/**
 * The run in crosses the corner sidewalk between the traffic signal and the street lamp by the café's south-west corner.
 * Both are walls to a slow car (a lamp below 4 m/s). Aiming at the café's centre took the car past the lamp with a metre
 * to spare, on a line that wandered 3 m from run to run, so one nudge (a traffic car) left it sat against the lamp, and
 * creeping forward from there never broke the café (the crash bot failed on b9c765f). So the bot follows a fixed line
 * from SWING through the middle of the gap, and backs out along it for a fresh run when it gets stuck near the end.
 */
const corner = { x: cafe.x - cafe.w / 2, z: cafe.z + cafe.d / 2 };
const nearest = (kind: PropKind): { x: number; z: number } =>
  knockableProps(MAINLAND).filter((p) => p.kind === kind).reduce((a, b) => (Math.hypot(a.x - corner.x, a.z - corner.z) < Math.hypot(b.x - corner.x, b.z - corner.z) ? a : b));
export const GAP = ((a, b) => ({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }))(nearest(PropKind.Signal), nearest(PropKind.LampPost));
export const RUN_IN = ((dx, dz) => ({ x: dx / Math.hypot(dx, dz), z: dz / Math.hypot(dx, dz) }))(GAP.x - SWING.x, GAP.z - SWING.z);
/** Where the run in meets the gap and the café's middle, and how far past the café counts as a miss. */
export const GAP_AT = (GAP.x - SWING.x) * RUN_IN.x + (GAP.z - SWING.z) * RUN_IN.z;
export const CAFE_AT = (cafe.x - SWING.x) * RUN_IN.x + (cafe.z - SWING.z) * RUN_IN.z;
export const MISSED = 6;

/**
 * The normal retry starts 9 m before the gap. If stopped by traffic well before
 * the gap, measure from the obstruction too. Leave a full acceleration run
 * instead of backing up only a car length and crawling into the same queue.
 */
export const RETRY_LINE = GAP_AT - 9;
export function retryFrom(stoppedAt: number): number {
  return Math.min(RETRY_LINE, stoppedAt - 14);
}

// On the return, aim the rear wheels down the avenue before reaching SWING.
// Simply reversing on the diagonal leaves the back of the car against the
// traffic signal on the near corner. Straighten once west of SWING to avoid a second turn in reverse.
export function backingYaw(x: number, z: number): number {
  // On the alternate side of the lamp, line up for a square second try
  // rather than reversing diagonally back into the blocked gap.
  if (x >= cafe.x - 2) return Math.atan2(cafe.x + 2 - x, Math.max(8, SWING.z - z));
  return Math.atan2(Math.min(0, SWING.x - x), Math.max(6, SWING.z - 5 - z));
}

/** A car still in the gap once the wait expires needs a different approach. */
export function gapOccupied(vehicles: readonly { id: number; x: number; z: number; speed: number }[], mine: number): boolean {
  return vehicles.some((v) => v.id !== mine && Math.abs(v.speed) < 1 && Math.hypot(v.x - GAP.x, v.z - GAP.z) < 3);
}

// A stopped car can fill the whole gap (9.5, 20.1 in the soak). Clear
// the near signal before turning past the other side of the lamp. Aim
// through the face once the front wheels are close.
const signalX = nearest(PropKind.Signal).x;
const clearSignal = { x: signalX - 2.7, z: SWING.z - 7 };
const wideEntry = { x: cafe.x + 4, z: corner.z };
const through = { x: cafe.x + 3, z: cafe.z + 1 };

export function retryAim(x: number, z: number): { x: number; z: number } {
  if (z > SWING.z - 4 && x < signalX) return clearSignal;
  return z < corner.z + 5 || x > cafe.x ? through : wideEntry;
}

/** A car standing within this many metres of the run in (SWING to just past the gap) blocks it. */
const LANE_HALF_WIDTH = 4;
/** A moving car on the cross street (within this many metres of the crossing along it, and of its middle across it) may cross the run in. */
const CROSSING_REACH = 18;
const CROSS_STREET_HALF_WIDTH = 8;
const CROSSING = { x: SWING.x + RUN_IN.x * GAP_AT * 0.55, z: SWING.z + RUN_IN.z * GAP_AT * 0.55 };

/** Whether another car stands in the run in or is driving at its crossing, so the bot should wait short of SWING. */
export function runInBlocked(vehicles: readonly { id: number; x: number; z: number; speed: number; wrecked?: boolean }[], mine: number): boolean {
  for (const v of vehicles) {
    if (v.id === mine) continue;
    const along = (v.x - SWING.x) * RUN_IN.x + (v.z - SWING.z) * RUN_IN.z;
    const across = Math.abs((v.x - SWING.x) * RUN_IN.z - (v.z - SWING.z) * RUN_IN.x);
    if (along > -2 && along < GAP_AT + 3 && across < LANE_HALF_WIDTH) return true;
    if (Math.abs(v.speed) > 1 && Math.abs(v.x - CROSSING.x) < CROSSING_REACH && Math.abs(v.z - CROSSING.z) < CROSS_STREET_HALF_WIDTH) return true;
  }
  return false;
}

/** Ground a car must cover in a second to count as making way (metres). */
const WAY = 1;

/**
 * Whether the bot's car is making way, by the ground it covers, sampled once a second (true until the first second is
 * up). The bot's stuck checks went by the car's own speed alone, and a car pinned against standing traffic keeps its
 * speed: the soak's Humvee sat against a car stood in the gap for 20 s reading 26 to 28 m/s, never backed out, and the
 * café stayed whole (PR #1674's run, 2026-12-12).
 */
export function wayTracker(): (x: number, z: number, t: number) => boolean {
  let at = NaN;
  let fromX = 0;
  let fromZ = 0;
  let making = true;
  return (x, z, t) => {
    if (Number.isNaN(at)) [at, fromX, fromZ] = [t, x, z];
    else if (t - at >= 1) {
      making = Math.hypot(x - fromX, z - fromZ) >= WAY * (t - at);
      [at, fromX, fromZ] = [t, x, z];
    }
    return making;
  };
}
