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

export interface SupplyProgress {
  /** The buildings searched since the last restock. */
  searched: number;
  /** The squad has cleared every building at least once this game. */
  fullPower: boolean;
}

/** Percentage added to the squad's shots against infected. Restocks never stack more power. */
export function supplyBonus(progress: SupplyProgress): number {
  if (progress.fullPower) return SUPPLY_SITES.length * SUPPLY_BOOST;
  let bonus = 0;
  for (let bits = progress.searched; bits; bits &= bits - 1) bonus += SUPPLY_BOOST;
  return bonus;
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
