import { TICK_HZ, type BridgeState } from '@game/shared';
import type { RoadNetwork } from '@game/shared/miami-roads';

/** #1501 owns routing and nearby vehicles. Keep this record until the front
 * bumper clears the control, including across short predecessor lanes. */
export function approach(roads: RoadNetwork, lane: number) {
  const controls = roads.junctionControl;
  return {
    lane,
    controls,
    kind: controls.kind(lane),
    line: roads.limits(lane)[1],
    stoppedAt: -1,
    /** Signed bumper station on this lane. Negative while still upstream. */
    front: 0,
    /** Distance to the preceding rear bumper, including across lane joins. */
    gap: Infinity,
    left: false,
    oncoming: false,
    /** A conflicting driver has precedence or is still in the junction. */
    conflicting: false,
  };
}

export type Approach = ReturnType<typeof approach>;

/** First arrival at an all-way stop wins. Stable vehicle id breaks simultaneous ties. */
export function precedes(a: Approach, id: number, b: Approach, otherId: number): boolean {
  return a.stoppedAt >= 0 && (b.stoppedAt < 0 || a.stoppedAt < b.stoppedAt || (a.stoppedAt === b.stoppedAt && id < otherId));
}

/** Hard upper bound on advance (m). Drivers may brake earlier. Never pull a car
 * back into a junction or trap one between the gates when the warning starts. */
export function permittedAdvance(
  car: Approach,
  tick: number,
  requested: number,
  bridges: readonly BridgeState[],
  venetian?: ReadonlyMap<number, BridgeState>,
): number {
  const { lane, controls, kind, line, front } = car;
  let limit = Math.min(requested, car.gap - 1.5);
  const gate = controls.gateLine(lane, bridges, venetian);
  if (front <= gate) limit = Math.min(limit, gate - front);
  if (front <= line && kind !== 'none') {
    let hold = car.conflicting;
    if (kind === 'signal') {
      hold ||= controls.light(lane, tick) !== 'green' || (car.left && car.oncoming);
    } else if (kind === 'stop' || kind === 'allWayStop') {
      if (line - front > 0.01) car.stoppedAt = -1;
      else if (car.stoppedAt < 0) car.stoppedAt = tick;
      hold ||= car.stoppedAt < 0 || tick - car.stoppedAt < TICK_HZ;
    }
    if (hold) limit = Math.min(limit, line - front);
  }
  return Math.max(0, limit);
}
