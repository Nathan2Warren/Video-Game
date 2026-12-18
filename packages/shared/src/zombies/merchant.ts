import { Weapon } from '../combat';
import type { PhysicsWorld } from '../physics';
import type { SimPlayer } from '../sim';
import { atSupplyFloor } from './supply-sites';
import { SUPPLIES, supplyOffer, type SquadStatus, type Supply } from './supplies';

export const MERCHANT_INTERVAL = 5;
export const MERCHANT_SLOTS = 4;
/** Curb stops on Harbor Key. Keep the carriageway and the supply cases accessible.
 * Site indices travel over the wire. Vans face north, with the counter at the back. */
export const MERCHANT_SITES = [
  { name: 'Pelican Fuel', x: -57.5, y: 0, z: -258, yaw: 0, avenue: -53 },
  { name: 'Market waterfront', x: 34.5, y: 0, z: -198, yaw: 0, avenue: 30 },
  { name: 'West quay', x: -57.5, y: 0, z: -178, yaw: 0, avenue: -53 },
  { name: 'North avenue', x: -4.5, y: 0, z: -252, yaw: 0, avenue: 0 },
  { name: 'Deco waterfront', x: 34.5, y: 0, z: -237, yaw: 0, avenue: 30 },
  { name: 'Bank corner', x: -4.5, y: 0, z: -173, yaw: 0, avenue: 0 },
] as const;

export interface MerchantState {
  site: number;
  /** Arrival wave within this run. Never reused, even when the same curb stop comes round again. */
  visit: number;
  /** One of each item per van, shared by the whole room. */
  sold: number;
}

export interface MerchantOrder {
  merchant: number;
  runId: number;
  purchases: number;
  visit: number;
  confirmed: boolean;
}

export function merchantWavesLeft({ visit }: MerchantState, wave: number): number {
  return Math.max(0, Math.min(2, visit + 2 - wave));
}

export const VAN_HALF = { x: 1.15, y: 1.35, z: 2.75 } as const;

/** Closest point on the outside of the body. End visibility rays just short of the van itself. */
export function merchantContact(p: SimPlayer, site: number) {
  const s = MERCHANT_SITES[site]!;
  const dx = p.x - s.x, dz = p.z - s.z;
  return {
    x: s.x + Math.sign(dx) * Math.min(Math.abs(dx), VAN_HALF.x + 0.05),
    y: s.y,
    z: s.z + Math.sign(dz) * Math.min(Math.abs(dz), VAN_HALF.z + 0.05),
  };
}

export function merchantInReach(p: SimPlayer, site: number): boolean {
  if (!atSupplyFloor(p) || !MERCHANT_SITES[site]) return false;
  const at = merchantContact(p, site);
  return Math.hypot(p.x - at.x, p.z - at.z) <= 2;
}

/** A parked shop is solid on both peers, without taking a driveable vehicle slot. */
export class MerchantVan {
  private current: number | undefined;

  constructor(private readonly physics: PhysicsWorld) {}

  park(site?: number): void {
    if (this.current === site) return;
    if (this.current !== undefined) this.physics.removeStatics('merchant-van');
    this.current = site;
    if (site === undefined) return;
    const s = MERCHANT_SITES[site]!;
    this.physics.addStatic({ x: s.x, y: s.y + VAN_HALF.y, z: s.z,
      hx: VAN_HALF.x, hy: VAN_HALF.y, hz: VAN_HALF.z }, 'merchant-van');
  }
}

export type MerchantOffer = {
  name: string;
  detail: string;
  price: number;
  reason: string;
} & (
  | { currency: 'points'; kind: 'weapon'; weapon: number }
  | { currency: 'points'; kind: 'armor' | 'ammo' }
  | { currency: 'scrap'; kind: 'perk'; supply: Supply }
);

const STOCK = [
  { weapon: Weapon.Sword, name: 'Sword', detail: 'Van exclusive · Long reach, no ammo needed.', price: 850, perk: 'guard' },
  { weapon: Weapon.Launcher, name: 'RPG', detail: 'Guaranteed launcher with five spare rockets.', price: 1600, perk: 'recovery' },
  { weapon: Weapon.Lmg, name: 'LMG', detail: 'Guaranteed 100-round belt gun with three spares.', price: 1450, perk: 'salvage' },
] as const;

/** The client quotes the same stock the server grants. Rank changes advance the squad purchase counter. */
export function merchantOffers(visit: number, squad: SquadStatus): readonly MerchantOffer[] {
  const stock = STOCK[(visit / MERCHANT_INTERVAL - 1) % STOCK.length]!;
  const upgrade = SUPPLIES.find(s => s.id === stock.perk)!;
  // Give fully ranked squads a useful alternative. Never switch the item on health or balance changes.
  const perk = squad[stock.perk] < upgrade.prices.length ? upgrade : SUPPLIES.find(s => s.id === 'shelter')!;
  const { rank, cost, reason } = supplyOffer(squad, perk);
  return [
    { kind: 'weapon', currency: 'points', weapon: stock.weapon, name: stock.name, detail: stock.detail, price: stock.price, reason: '' },
    { kind: 'armor', currency: 'points', name: 'Body armor', detail: 'Full armor · Half the rack price.', price: 500, reason: '' },
    { kind: 'ammo', currency: 'points', name: 'Ammo bundle', detail: 'Refill all your guns, including reserves.', price: 300, reason: '' },
    { kind: 'perk', currency: 'scrap', supply: perk.id, name: perk.name + (perk.id === 'shelter' ? '' : ' ' + (rank + 1)),
      detail: 'Half price · ' + perk.detail, price: (cost ?? 0) / 2, reason },
  ];
}
