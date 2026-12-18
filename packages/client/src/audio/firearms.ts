import { Weapon, WEAPONS } from '@game/shared';

/** Keyed by slot so the original sidearm and carbine keep their own banks. */
export const FIREARMS: Readonly<Partial<Record<number, string>>> = {
  [Weapon.Shotgun]: 'm1014', [Weapon.Rifle]: 'awp', [Weapon.Lmg]: 'm249', [Weapon.Smg]: 'smg',
  [Weapon.M9]: 'm9', [Weapon.G18]: 'g18', [Weapon.M1917]: 'm1917', [Weapon.DesertEagle]: 'desert-eagle',
  [Weapon.MiniUzi]: 'mini-uzi', [Weapon.M1873]: 'm1873', [Weapon.Ak47]: 'ak47', [Weapon.M4A1]: 'm4a1',
  [Weapon.ScarL]: 'scar-l', [Weapon.G36]: 'g36', [Weapon.Groza]: 'groza', [Weapon.An94]: 'an94',
  [Weapon.M14]: 'm14', [Weapon.Kar98k]: 'kar98k', [Weapon.M24]: 'm24', [Weapon.M82B]: 'm82b',
};

/** Pitch of the recorded bolt movement. The M82B cycles as part of the report. */
export const BOLT_RATE: Readonly<Partial<Record<number, number>>> = {
  [Weapon.Rifle]: 0.92, [Weapon.M24]: 1.04, [Weapon.Kar98k]: 0.84,
};

/** Boot recordings are an immediate fallback if an individual take is still loading. */
export function reportFamily(slot: number): string {
  switch (WEAPONS[slot]?.family ?? slot) {
    case Weapon.Sidearm:
    case Weapon.Smg: return 'sidearm';
    case Weapon.Shotgun: return 'm1014';
    case Weapon.Rifle: return 'rifle';
    default: return 'carbine';
  }
}
