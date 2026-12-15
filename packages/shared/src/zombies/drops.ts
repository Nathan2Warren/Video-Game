import { TICK_HZ } from '../constants';

export const DROP_FLIGHT = 12 * TICK_HZ;
export const DROP_RETRY = 6 * TICK_HZ;
export const DROP_NOISE = 15 * TICK_HZ;
export const DROP_EXPIRY = 45 * TICK_HZ;
export const DROP_OPEN = 3 * TICK_HZ;
export const BEACON_RADIUS = 80;
export const DROP_SCRAP = 80;

// Sidewalks outside the ten-metre carriageways. IDs are stable across peers and break distance ties.
export const DROP_SITES = [
  { id: 1, x: 23.5, y: 0, z: -173 },
  { id: 2, x: 36.6, y: 0, z: -172 },
  { id: 3, x: 23.5, y: 0, z: -261 },
  { id: 4, x: 36.6, y: 0, z: -265 },
  { id: 5, x: -6.6, y: 0, z: -237 },
  { id: 6, x: -6.6, y: 0, z: -195 },
  { id: 7, x: -46.5, y: 0, z: -233 },
  { id: 8, x: -46.5, y: 0, z: -195 },
] as const;

export type DropSite = typeof DROP_SITES[number];
export interface DropState {
  site: number;
  /** Absolute server tick, also the interaction generation. Landing needs explicit confirmation. */
  landsAt: number;
  rerouted: boolean;
  landed: boolean;
  opened: boolean;
}

export const dropSite = (id: number): DropSite | undefined => DROP_SITES[id - 1];
export const dropWave = (wave: number) => wave > 0 && wave % 3 === 0;
