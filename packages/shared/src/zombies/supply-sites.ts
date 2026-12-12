import { TICK_HZ } from '../constants';
import { Buttons } from '../movement';
import type { InputCommand } from '../input';
import type { SimPlayer } from '../sim';

/**
 * Harbor Key's ground-floor supply cases. Order is the bit position on the wire.
 * Cases face the door, several metres inside so the sidewalk can't trigger them.
 */
export const SUPPLY_SITES = [
  { building: 'market-1', name: 'Low Tide', kind: 'ammo', x: 18.5, z: -202.5, yaw: 0 },
  { building: 'market-2', name: 'Key Corner Deli', kind: 'aid', x: 18, z: -182.6, yaw: -Math.PI / 2 },
  { building: 'deco-e2', name: 'Offshore Surf', kind: 'ammo', x: 11.5, z: -230, yaw: Math.PI },
  { building: 'deco-e1', name: 'Bayside Pharmacy', kind: 'aid', x: 18, z: -247.75, yaw: -Math.PI / 2 },
  { building: 'deco-w1', name: 'Ocean Deco', kind: 'ammo', x: -13, z: -203, yaw: 0 },
  { building: 'pelican-fuel', name: 'Pelican Fuel', kind: 'aid', x: -39.17, z: -259.8, yaw: 0 },
] as const;

export const ALL_SUPPLIES = (1 << SUPPLY_SITES.length) - 1;
export const SUPPLY_REACH = 1.35;
export const SUPPLY_HEAL = 30;
export const SUPPLY_SCRAP = 15;
export const SUPPLY_BOOST = 5;

export const SUPPLY_CHANNEL_SECONDS = 30;
export const SUPPLY_CHANNEL_TICKS = SUPPLY_CHANNEL_SECONDS * TICK_HZ;

export interface SupplyChannel {
  player: number;
  site: number;
  /** Server tick, so every teammate can animate the same countdown between updates. */
  endsAt: number;
}

export interface SupplyProgress {
  /** The buildings searched since the last restock. */
  searched: number;
  /** Upgrades completed in this run, independent of loot restocks. */
  upgraded: number;
  channel: SupplyChannel | null;
}

/** Percentage added to the squad's shots against infected. Restocks never stack more power. */
export function supplyBonus(progress: Pick<SupplyProgress, 'upgraded'>): number {
  let bonus = 0;
  for (let bits = progress.upgraded; bits; bits &= bits - 1) bonus += SUPPLY_BOOST;
  return bonus;
}

/** Both the case and its console are accessible only on foot at ground level. */
export function atSupplyFloor(p: SimPlayer): boolean {
  return !p.vehicle && !p.down && !p.ride && !p.mode && !p.jack && !p.pilot && !p.airborne && Math.abs(p.y) < 0.6;
}

export function breaksUpgrade(input: InputCommand): boolean {
  return !!(input.moveX || input.moveZ || input.buttons & (Buttons.Fire | Buttons.Jump | Buttons.Use | Buttons.Detonate | Buttons.Flare));
}

export function supplyAt(x: number, z: number, searched: number): number {
  for (let i = 0; i < SUPPLY_SITES.length; i++) {
    if (searched & (1 << i)) continue;
    const site = SUPPLY_SITES[i]!;
    const dx = x - site.x;
    const dz = z - site.z;
    if (dx * dx + dz * dz <= SUPPLY_REACH * SUPPLY_REACH) return i;
  }
  return -1;
}
