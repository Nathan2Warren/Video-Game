import { TICK_HZ } from '../constants';

/** The targets are absolute. Only transitions sample the outgoing curve on the server. */
const WEATHER = {
  outbreak: { target: 0, seconds: 0 },
  evacuation: { target: 0, seconds: 75 },
  'rolling-blackouts': { target: 0.2, seconds: 90 },
  'grid-failure': { target: 0.6, seconds: 90 },
  storm: { target: 1, seconds: 90 },
  isolation: { target: 0.12, seconds: 120 },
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

/** The sky, fog and rain ease together on room time, including breathers. */
export function zombieWeatherBlend(city: ZombieCityState, tick: number): number {
  const { seconds } = WEATHER[city.stage];
  if (!seconds) return 1;
  const t = Math.max(0, Math.min(1, (tick - city.stageTick) / (seconds * TICK_HZ)));
  return t * t * (3 - 2 * t);
}

export function zombieRainAt(city: ZombieCityState, tick: number): number {
  const start = city.rainStart / 255;
  return start + (WEATHER[city.stage].target - start) * zombieWeatherBlend(city, tick);
}
