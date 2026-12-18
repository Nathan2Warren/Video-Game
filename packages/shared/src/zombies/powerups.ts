import { TICK_HZ } from '../constants';

/** Order is the network ID. A zero duration means the effect resolves immediately. */
export const POWER_KINDS = ['double', 'infinite', 'insta', 'max', 'carpenter', 'adrenaline', 'nuke'] as const;
export type PowerKind = typeof POWER_KINDS[number];
export const POWER_LABELS: Record<PowerKind, string> = {
  double: 'Double Points', infinite: 'Infinite Ammo', insta: 'Insta-Kill', max: 'Max Ammo',
  carpenter: 'Carpenter', adrenaline: 'Adrenaline', nuke: 'Nuke',
};
export const POWER_TICKS: Record<PowerKind, number> = {
  double: 30 * TICK_HZ, infinite: 20 * TICK_HZ, insta: 15 * TICK_HZ, max: 0,
  carpenter: 0, adrenaline: 20 * TICK_HZ, nuke: 0,
};
export const POWER_LIFETIME = 15 * TICK_HZ;
export const POWER_LIMIT = 4;
export const POWER_REACH = 1.25;

export interface PowerPickup {
  id: number;
  kind: PowerKind;
  x: number;
  y: number;
  z: number;
  expiresAt: number;
}

/** Deadlines use absolute server ticks so late joiners and reconnects see the same time left. */
export interface PowerState {
  pickups: PowerPickup[];
  effects: { kind: PowerKind; until: number }[];
  last?: { id: number; kind: PowerKind; until: number };
}
