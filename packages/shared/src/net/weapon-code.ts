import { WEAPONS } from '../combat';
import { rareWeapon } from '../zombies/rare-weapons';

/** Pickup, reserve and crate entries have a spare bit. The crate's 255 sentinel is handled separately. */
const RARE = 0x80;

export function weaponCode(item: { weapon: number; rare?: boolean }): number {
  if (!WEAPONS[item.weapon] || item.weapon >= RARE || (item.rare && !rareWeapon(item.weapon))) throw new Error('bad weapon code');
  return item.weapon | (item.rare ? RARE : 0);
}

export function readWeaponCode(code: number): { weapon: number; rare?: boolean } {
  const weapon = code & (RARE - 1);
  if (!WEAPONS[weapon] || ((code & RARE) && !rareWeapon(weapon))) throw new Error('bad weapon code');
  return code & RARE ? { weapon, rare: true } : { weapon };
}
