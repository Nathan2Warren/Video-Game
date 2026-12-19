import {
  GEAR_USES, powered, SOCKETS, type FieldGear, type GearKind, type UtilityAction,
} from './fortifications';
import type { ZombiePhase } from './rules';

type Site = Pick<FieldGear, 'x' | 'y' | 'z'>;

export function utilityRange(a: Site, b: Site, radius: number): boolean {
  return Math.abs(a.y - b.y) < 2 && (a.x - b.x) ** 2 + (a.z - b.z) ** 2 <= radius * radius;
}

/** Power can cross a wall to an outside camera, but never reaches a different storey. */
export function utilityPowered(g: Site, gear: readonly FieldGear[], power: readonly number[], wave: number, phase: ZombiePhase): boolean {
  if (gear.some(v => !v.packed && v.kind === 'genset' && v.remaining && utilityRange(g, v, 15))) return true;
  return power.some((until, i) => {
    const site = SOCKETS[i * 3 + 2];
    return site && powered(until, wave, phase) && utilityRange(g, { ...site, y: 0 }, 15);
  });
}

export const needsPower = (kind: GearKind) => kind === 'repairStation' || kind === 'ammoPress' || kind === 'medStation' ||
  kind === 'camera' || kind === 'sensor' || kind === 'alarm' || kind === 'floodlight';

export function benchCost(gear: readonly FieldGear[] | undefined, p: Site, cost: number): number {
  return gear?.some(g => g.kind === 'bench' && !g.packed && utilityRange(g, p, 8)) ? Math.ceil(cost * 0.75) : cost;
}

/** A new kit's charge count, distinct from its maximum for lockers and alarms. */
export const initialCharge = (kind: GearKind) =>
  kind === 'locker' || kind === 'sensor' || kind === 'alarm' ? 0 : GEAR_USES[kind];

export function serviceAction(g: FieldGear): UtilityAction | undefined {
  if (g.packed) return;
  if (g.kind === 'locker') return g.remaining ? 'retrieve' : 'stow';
  if (g.kind === 'ammoPress') return 'pressAmmo';
  if (g.remaining) return;
  if (g.kind === 'genset') return 'fuelKit';
  if (g.kind === 'repairStation') return 'loadScrap';
  if (g.kind === 'medStation') return 'stockMed';
}
