import type { ZombieCityStage } from '@game/shared';

interface Population {
  readonly traffic: number;
  readonly civilians: number;
  readonly police: number;
}

/** Percent of each configured pool, never a multiplier on the previous stage. */
export const POPULATION: Record<ZombieCityStage, Population> = {
  outbreak: { traffic: 100, civilians: 100, police: 100 },
  evacuation: { traffic: 70, civilians: 75, police: 75 },
  'rolling-blackouts': { traffic: 35, civilians: 40, police: 40 },
  'grid-failure': { traffic: 10, civilians: 15, police: 0 },
  storm: { traffic: 0, civilians: 5, police: 0 },
  isolation: { traffic: 0, civilians: 0, police: 0 },
};

export function populationLimit(count: number, percent: number, losses = 0): number {
  return Math.max(0, Math.min(count - losses, Math.floor(count * percent / 100)));
}
