import { TICK_HZ } from '../constants';
import { Weapon, WEAPONS, hasWeapon } from '../combat';
import type { Rng } from '../rng';

/**
 * Zombie Survival's economy (docs/PLAN.md M6b): everyone starts with a sidearm, bat and knife, earns points for
 * hurting and killing the infected, and spends them at wall buys, the armor rack, the ammo crate and the mystery
 * crate. Points are per game and per player: never saved and never cash (cash is account-keyed, `Wallet`). Pure
 * tables and functions, so the server's checks and the client's prompts agree.
 */

/** Points for each hit on one of the infected, and the bonus for the kill by how it died. */
export const ZOMBIE_HIT_POINTS = 10;
export type KillHow = 'body' | 'head' | 'melee' | 'other';
export const ZOMBIE_KILL_POINTS: Record<KillHow, number> = { body: 60, head: 100, melee: 130, other: 70 };
/** To each player still up when a wave is cleared, times the wave number (a small team bonus). */
export const ZOMBIE_WAVE_POINTS = 25;
/** Armor soaks this much of the infected's damage before health. Zombie bites only: bullets and blasts ignore it. */
export const ZOMBIE_ARMOR_MAX = 50;
/** The mystery crate's roll: the guns spin this long before the one you get settles. */
export const CRATE_ROLL_TICKS = Math.round(2.4 * TICK_HZ);
/** Within this many metres of a buy point (on foot) you can use it. */
export const SHOP_REACH = 2.4;

/** Spare magazines carried with each gun in a zombie room, full: the sidearm's start, and what a buy or refill gives. */
const RESERVE_MAGS: Partial<Record<number, number>> = {
  [Weapon.Sidearm]: 4,
  [Weapon.Carbine]: 4,
  [Weapon.Shotgun]: 6,
  [Weapon.Rifle]: 5,
  [Weapon.Flamethrower]: 2,
  [Weapon.Launcher]: 5,
  [Weapon.Smg]: 5,
  [Weapon.Lmg]: 3,
};
/** Rounds held back (beyond the magazine) for a gun when full; 0 for weapons without reserves (melee). */
export function reserveFull(weapon: number): number {
  const w = WEAPONS[weapon];
  if (!w || !w.magazine || (w.kind !== 'gun' && w.kind !== 'launcher' && w.kind !== 'flame')) return 0;
  return w.magazine * (RESERVE_MAGS[weapon] ?? 4);
}

/** Spare rounds a starting gun carries into a zombie game: one magazine (ammo is scarce; kills drop more). */
export function reserveStart(weapon: number): number {
  return Math.min(reserveFull(weapon), WEAPONS[weapon]?.magazine ?? 0);
}

export type ShopKind = 'gun' | 'armor' | 'ammo' | 'crate';

export interface ShopSpot {
  kind: ShopKind;
  /** The gun a wall buy sells. */
  weapon?: number;
  /** Price in points for the gun, armor, ammo crate refill or mystery crate roll. */
  price: number;
  x: number;
  z: number;
  /** The way the board's front faces (yaw: 0 faces -z), to stand in front of it. */
  face: number;
}

const EAST = -Math.PI / 2;
const WEST = Math.PI / 2;
const NORTH = 0;
const SOUTH = Math.PI;

/**
 * Buy points round the start plaza on Harbor Key (ZOMBIE_ZONE, the crossing of the east avenue and the middle street):
 * boards on the shop fronts west of the avenue and both sides of the middle street, and the crates on the beach side.
 * Free-standing boards a hand off the wall, so a facade blown open leaves them standing, and clear of the street palms.
 */
export const ZOMBIE_SHOP: readonly ShopSpot[] = [
  { kind: 'gun', weapon: Weapon.Sidearm, price: 500, x: 22.25, z: -233, face: EAST },
  { kind: 'gun', weapon: Weapon.Shotgun, price: 500, x: 22.25, z: -228.6, face: EAST },
  { kind: 'gun', weapon: Weapon.Smg, price: 1000, x: 22.25, z: -245, face: EAST },
  { kind: 'gun', weapon: Weapon.Carbine, price: 1500, x: 10, z: -225.75, face: SOUTH },
  { kind: 'gun', weapon: Weapon.Rifle, price: 2500, x: 10, z: -207.25, face: NORTH },
  { kind: 'armor', price: 1000, x: 18, z: -207.25, face: NORTH },
  { kind: 'gun', weapon: Weapon.Flamethrower, price: 3000, x: 22.25, z: -251, face: EAST },
  { kind: 'crate', price: 950, x: 37.2, z: -220, face: WEST },
  { kind: 'ammo', price: 400, x: 37.2, z: -226, face: WEST },
];

export const PRIMARY_WEAPONS: readonly number[] = [Weapon.Carbine, Weapon.Smg, Weapon.Shotgun, Weapon.Rifle, Weapon.Lmg];
export const PRIMARY_LIMIT = 2;

export function primaryCount(owned: number): number {
  let count = 0;
  for (const w of PRIMARY_WEAPONS) if (hasWeapon(owned, w)) count++;
  return count;
}

/** A paid crate roll holds its slot until it lands. Buying ammo never needs a new slot. */
export function canAddWeapon(owned: number, weapon: number, pending = -1): boolean {
  if (weapon === pending || hasWeapon(owned, weapon)) return false;
  return !PRIMARY_WEAPONS.includes(weapon) || primaryCount(owned) + Number(PRIMARY_WEAPONS.includes(pending)) < PRIMARY_LIMIT;
}

/** Guns the mystery crate gives, weighted toward the better ones. */
export const CRATE_TABLE: readonly { weapon: number; weight: number }[] = [
  { weapon: Weapon.Shotgun, weight: 2 },
  { weapon: Weapon.Carbine, weight: 3 },
  { weapon: Weapon.Rifle, weight: 3 },
  { weapon: Weapon.Flamethrower, weight: 3 },
  { weapon: Weapon.Launcher, weight: 3 },
  { weapon: Weapon.Smg, weight: 2 },
  { weapon: Weapon.Lmg, weight: 4 },
];

/** A roll of the crate: a gun from the table that the player doesn't carry, or -1 when nothing fits. */
export function crateRoll(rng: Rng, owned: number): number {
  const open = CRATE_TABLE.filter((e) => canAddWeapon(owned, e.weapon));
  if (!open.length) return -1;
  let r = rng.next() * open.reduce((s, e) => s + e.weight, 0);
  for (const e of open) {
    r -= e.weight;
    if (r < 0) return e.weapon;
  }
  return open[open.length - 1]!.weapon;
}

/** The buy point a player at (x, z) can use, or -1. */
export function shopAt(x: number, z: number): number {
  let best = -1;
  let bd = SHOP_REACH;
  ZOMBIE_SHOP.forEach((s, i) => {
    const d = Math.hypot(s.x - x, s.z - z);
    if (d < bd) {
      bd = d;
      best = i;
    }
  });
  return best;
}

/** What a buy point offers someone carrying `owned` with `inHand` drawn: a gun, its ammo, armor, a refill, or a roll. */
export interface ShopOffer {
  what: 'gun' | 'ammo' | 'armor' | 'crate';
  /** The gun bought, or whose ammo is refilled. */
  weapon: number;
  price: number;
}

/** A wall refill costs 40% of the gun's price, both on the sign and at checkout. */
export function wallAmmoPrice(gunPrice: number): number {
  return Math.round(gunPrice * 0.4);
}

export function shopOffer(spot: number, owned: number, inHand: number): ShopOffer | null {
  const s = ZOMBIE_SHOP[spot];
  if (!s) return null;
  if (s.kind === 'gun') {
    const weapon = s.weapon!;
    return hasWeapon(owned, weapon) ? { what: 'ammo', weapon, price: wallAmmoPrice(s.price) } : { what: 'gun', weapon, price: s.price };
  }
  if (s.kind === 'ammo') return reserveFull(inHand) > 0 ? { what: 'ammo', weapon: inHand, price: s.price } : null;
  if (s.kind === 'armor') return { what: 'armor', weapon: -1, price: s.price };
  return { what: 'crate', weapon: -1, price: s.price };
}

/** The reply to a buy, shown to the buyer (index on the wire). */
export const ZOMBIE_NOTICES = ['', 'Not enough points', 'Ammo is full', 'Armor is full', 'Bought', 'Armor on', 'Ammo refilled', 'The crate is rolling', 'No crate weapon fits your inventory',
  'Squad funds changed. Try again.', 'Not enough squad scrap', 'Already at max rank', 'Everyone is at full health',
  'Shield already used this wave', 'Guard upgraded', 'Recovery upgraded', 'Salvage upgraded', 'Squad healed', 'Squad shield active',
  'Barricade built. Face it to repair.', 'Barricade repaired', 'Panel limit reached · Dismantle a piece first',
  'Stand on foot to build', 'Find clear, level ground', 'Infected in the way', 'Aim at the damaged barricade again', 'Barricade at full strength',
  'Move closer with a clear path', 'Already being helped', 'Interrupted · Release to retry',
  'Stay still to help',
  'Fortification fitted', 'Mount lost · Choose another opening', 'Keep the doorway and supply route clear',
  'Wait for an empty, stopped car', 'Already fitted or unavailable', 'Dismantled · No refund', 'Stand clear of the doorway',
  'Door open', 'Door closed', 'Generator running', 'Fortification changed · Try again',
  'Drop secured · +80 scrap and ammo', 'Drop no longer available', 'Landing blocked · Flight waved off',
  'Equipment limit reached · Packed gear counts', 'Packed for the squad · Redeploy for free',
  'Equipment deployed', 'Charge detonated', 'Equip a gun that takes ammo',
  'Move the equipment clear of people and infected',
  'Merchant has left', 'Sold out', 'Confirm squad scrap first', 'Already owned or no free slot',
  'Revive point unavailable', 'Clear space at the revive point', 'Teammate back in action', 'Your squad brought you back',
  'Power needed · Place or refuel a generator', 'Primary stowed', 'Primary retrieved', 'Equip a primary first', 'Station restocked',
] as const;
export const ZombieNotice = { None: 0, Poor: 1, AmmoFull: 2, ArmorFull: 3, Bought: 4, Armored: 5, Refilled: 6, Rolling: 7, CrateEmpty: 8,
  StaleOrder: 9, ScrapPoor: 10, MaxRank: 11, Healthy: 12, ShieldUsed: 13,
  Guard: 14, Recovery: 15, Salvage: 16, Aid: 17, Shelter: 18,
  Built: 19, Repaired: 20, PanelLimit: 21, BarricadeOnFoot: 22, BarricadeBlocked: 23,
  BarricadeOccupied: 24, BarricadeMoved: 25, BarricadeFull: 26,
  OutOfReach: 27, Busy: 28, Interrupted: 29, Moving: 30,
  Fitted: 31, NoMount: 32, RouteBlocked: 33, CarBusy: 34, AlreadyFitted: 35, Dismantled: 36, DoorBusy: 37,
  Opened: 38, Closed: 39, Powered: 40, TargetChanged: 41,
  DropOpened: 42, DropGone: 43, WaveOff: 44,
  GearLimit: 45, Packed: 46, Deployed: 47, Detonated: 48, NeedsGun: 49, GearOccupied: 50,
  MerchantGone: 51, SoldOut: 52, ConfirmScrap: 53, NoSlot: 54,
  RecallUnavailable: 55, RecallBlocked: 56, Recalled: 57, Returned: 58,
  NoPower: 59, Stowed: 60, Retrieved: 61, NeedsPrimary: 62, StationStocked: 63,
} as const;

/** Points a late joiner starts with: half the room's median, rounded down to 50, so joining wave 6 isn't hopeless. */
export function catchUpPoints(others: readonly number[]): number {
  if (!others.length) return 0;
  const sorted = [...others].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  const median = sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
  return Math.floor(median / 2 / 50) * 50;
}
