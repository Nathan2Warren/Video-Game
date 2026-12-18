import { Weapon } from '../combat';
import { TICK_HZ } from '../constants';

/** One perk per base weapon. The normal weapon id still owns the slot, magazine and reserve. */
export const RARE_PERKS = {
  burnTicks: 3 * TICK_HZ,
  blastRadius: 3, blastDamage: 50, blastTargets: 5,
  chainRange: 4, chainTargets: 2, chainDamage: 14,
  heal: 5,
  pierceTargets: 2, pierceScale: 0.65,
} as const;

export const RARE_CHANCE = { drop: 0.25, special: 0.03, crate: 0.08 } as const;

const variants: Partial<Record<number, { name: string; perk: string }>> = {
  [Weapon.Shotgun]: { name: 'Incendiary shotgun', perk: `Sets infected on fire for ${RARE_PERKS.burnTicks / TICK_HZ}s` },
  [Weapon.Rifle]: { name: 'Explosive sniper', perk: 'Headshots blast nearby infected' },
  [Weapon.Smg]: { name: 'Electric SMG', perk: `Arcs to ${RARE_PERKS.chainTargets} more infected` },
  [Weapon.Carbine]: { name: 'Vampire rifle', perk: `+${RARE_PERKS.heal} health per kill` },
  [Weapon.Lmg]: { name: 'Piercing LMG', perk: `Hits up to ${RARE_PERKS.pierceTargets} more infected in line` },
};

export const RARE_WEAPONS: readonly number[] = Object.keys(variants).map(Number);
export const rareWeapon = (weapon: number) => variants[weapon];
