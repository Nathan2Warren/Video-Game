import { TICK_HZ } from '../constants';

/** The targets are absolute. Only transitions sample the outgoing curve on the server. */
const RAIN = {
  outbreak: { target: 0, seconds: 0 },
  evacuation: { target: 0, seconds: 20 },
  'rolling-blackouts': { target: 0.2, seconds: 25 },
  'grid-failure': { target: 0.6, seconds: 30 },
  storm: { target: 1, seconds: 25 },
  isolation: { target: 0.12, seconds: 35 },
} as const;

export const ZOMBIE_CITY_STAGES = ['outbreak', 'evacuation', 'rolling-blackouts', 'grid-failure', 'storm', 'isolation'] as const;
export type ZombieCityStage = typeof ZOMBIE_CITY_STAGES[number];

/** Retain this baseline for late arrivals. Only a live change starts a transmission. */
export interface ZombieCityState {
  readonly runId: number;
  readonly stage: ZombieCityStage;
  readonly stageTick: number;
  /** Intensity at stageTick, quantized once to a byte. */
  readonly rainStart: number;
}

/** Active fights only. Breathers and results keep the last transition. */
export function zombieCityStage(wave: number, quota: number, resolved: number): ZombieCityStage {
  const halfway = resolved >= Math.ceil(quota / 2);
  if (wave > 8 || (wave === 8 && halfway)) return 'isolation';
  if (wave >= 7) return 'storm';
  if (wave > 5 || (wave === 5 && halfway)) return 'grid-failure';
  if (wave >= 4) return 'rolling-blackouts';
  if (wave > 2 || (wave === 2 && halfway)) return 'evacuation';
  return 'outbreak';
}

/** Smoothstep in room ticks, including time spent in a breather. Returns 0..1. */
export function zombieRainAt(city: ZombieCityState, tick: number): number {
  const { target, seconds } = RAIN[city.stage];
  if (!seconds) return target;
  const t = Math.max(0, Math.min(1, (tick - city.stageTick) / (seconds * TICK_HZ)));
  const start = city.rainStart / 255;
  return start + (target - start) * t * t * (3 - 2 * t);
}
