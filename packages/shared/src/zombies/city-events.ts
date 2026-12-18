import { TICK_HZ } from '../constants';
import { Weapon } from '../combat';

/** Stable order on the wire. Offers carry a site id and an absolute room deadline. */
export const CITY_EVENT_KINDS = ['convoy', 'police', 'truck', 'cache', 'helicopter', 'survivor', 'power'] as const;
export type CityEventKind = typeof CITY_EVENT_KINDS[number];
export interface CityEventState {
  kind: CityEventKind;
  site: number;
  /** Travel deadline while open, dismissal time once claimed. */
  expiresAt: number;
  claimedBy?: number;
  /** A claimed weapon reward was paid out as squad scrap. */
  salvaged?: boolean;
}

export const CITY_EVENT_RADIUS = 3;
export const CITY_EVENT_TRAVEL = 90 * TICK_HZ;
export const CITY_POWER_SECONDS = 90;
export const CITY_TRUCK_SCRAP = 160;
export const CITY_SPARE_SCRAP = 80;
export const CITY_MEDICINE = 40;

/** The current cache uses a crate-only gun. Never promise an item that isn't available yet. */
export const CITY_EVENTS = {
  convoy: { title: 'Convoy wreck', reward: 'Carbine + squad ammo' },
  police: { title: 'Police distress call', reward: '2 allied officers' },
  truck: { title: 'Armored truck', reward: `+${CITY_TRUCK_SCRAP} squad scrap` },
  cache: { title: 'Weapon cache', reward: 'LMG' },
  helicopter: { title: 'Helicopter wreck', reward: `RPG + ${CITY_MEDICINE} squad HP` },
  survivor: { title: 'Trapped survivor', reward: 'Companion for this run' },
  power: { title: 'Power station', reward: `City power for ${CITY_POWER_SECONDS}s` },
} as const;

export function cityEventWeapon(kind: CityEventKind): number | undefined {
  if (kind === 'convoy') return Weapon.Carbine;
  if (kind === 'cache') return Weapon.Lmg;
  if (kind === 'helicopter') return Weapon.Launcher;
  return undefined;
}

export function cityEventReward({ kind, salvaged }: CityEventState): string {
  if (!salvaged) return CITY_EVENTS[kind].reward;
  const scrap = `+${CITY_SPARE_SCRAP} squad scrap`;
  if (kind === 'convoy') return `${scrap} + squad ammo`;
  if (kind === 'helicopter') return `${scrap} + ${CITY_MEDICINE} squad HP`;
  return scrap;
}
