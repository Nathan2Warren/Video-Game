import {
  unset,
  canAddWeapon,
  crossingBarricade,
  DROPPED_PICKUP_BASE,
  DROPPED_PICKUP_TICKS,
  isDead,
  MAX_PICKUPS_PER_SNAPSHOT,
  WEAPON_PICKUP_RADIUS,
  PICKUP_RESPAWN_TICKS,
  pickupSpots,
  rareWeapon,
  reserveStart,
  type Armory,
  type Simulation,
  TICK_HZ,
  WATER_LEVEL,
  WEAPONS,
  type WeaponPickup,
} from '@game/shared';
import type { Combat } from './combat';
import { floor, type Feet } from './rescue-ground';

interface Placed extends WeaponPickup {
  /** The tick a taken pickup comes back, 0 while it's lying there. */
  back: number;
}

/** A weapon lost over open water sinks to this depth under the surface (m) and is shown for this long (ticks). */
export const SUNK_DEPTH = 1.2;
export const SUNK_TICKS = 3 * TICK_HZ;

const FLIGHT_TICKS = Math.round(0.45 * TICK_HZ);
const TOSS_RANGE = 3;

interface Rounds { ammo: number; reserve: number }

interface Dropped extends WeaponPickup {
  transfer?: Rounds & { owner: number; reclaimAt: number };
  /** Let nearby players read a rare weapon's perk before automatic collection. */
  readyAt?: number;
  flight?: { x: number; y: number; z: number; start: number };
  until: number;
}


/**
 * Weapons on the ground: the placed ones (back 30 s after they're taken) and ones that fell from
 * people who died. Walking over one you don't carry picks it up; it goes into your hands only if they were empty (fists).
 */
export class WeaponPickups {
  private placed: Placed[];
  private dropped: Dropped[] = [];
  /** Dropped weapons kept at once; the oldest goes first. Leaves room in the snapshot for the placed ones. */
  private readonly maxDropped: number;
  private tick = 0;
  private nextDropId = DROPPED_PICKUP_BASE;

  constructor(
    private sim: Simulation,
    private combat: Combat,
    armory: Armory = 'testing',
    base = false,
  ) {
    this.placed = pickupSpots(armory, base).map((s, i) => ({ ...s, id: i + 1, back: 0 }));
    this.maxDropped = MAX_PICKUPS_PER_SNAPSHOT - this.placed.length;
    combat.onToss = (id, weapon, ammo, reserve, yaw, tick, rare) => this.toss(id, weapon, ammo, reserve, yaw, tick, rare);
    combat.onDrop = (weapon, x, y, z, tick, rareAmmo) => this.drop(weapon, x, y, z, tick, rareAmmo);
  }

  resetDrops(): void {
    this.dropped.length = 0;
  }

  /** Pick a clear landing on this floor. A wall immediately in front means dropping at your feet. */
  private toss(id: number, weapon: number, ammo: number, reserve: number, yaw: number, tick: number, rare: boolean): boolean {
    const p = this.sim.players.get(id);
    if (!p || this.dropped.length >= this.maxDropped) return false;
    const physics = this.sim.physics;
    const dx = -Math.sin(yaw), dz = -Math.cos(yaw);
    const obstruction = physics.raycast(p.x, p.y + 0.8, p.z, dx, 0, dz, TOSS_RANGE + 0.4);
    const range = obstruction ? Math.max(0, obstruction.t - 0.4) : TOSS_RANGE;
    for (let d = range; d >= 0; d = Math.max(0, d - 0.5)) {
      const x = p.x + dx * d, z = p.z + dz * d;
      const floor = physics.raycast(x, p.y + 0.8, z, 0, -1, 0, 2);
      const y = floor ? p.y + 0.8 - floor.t : physics.floorAt(x, z, p.y);
      if (!floor?.vehicle && y >= WATER_LEVEL && Math.abs(y - p.y) < 0.75 &&
          !crossingBarricade(physics.barricades, p, x, y, z, TOSS_RANGE)) {
        this.dropped.push({
          id: this.nextDropId, weapon, x, y, z, until: tick + DROPPED_PICKUP_TICKS,
          ...(rare ? { rare: true, readyAt: tick + TICK_HZ } : {}),
          transfer: { owner: id, ammo, reserve, reclaimAt: tick + 3 * TICK_HZ },
          flight: { x: p.x, y: p.y + 1, z: p.z, start: tick },
        });
        this.advanceId();
        return true;
      }
      if (!d) break;
    }
    return false;
  }

  /** A fresh find has a standard magazine and starting spares. Never evict a teammate's toss for one. */
  reward(weapon: number, at: Feet, tick: number): void {
    if (this.combat.armory !== 'zombies' || !rareWeapon(weapon) || this.dropped.length >= this.maxDropped) return;
    const y = floor(this.sim, at, 2);
    if (y !== null) this.drop(weapon, at.x, y, at.z, tick, { ammo: WEAPONS[weapon]!.magazine, reserve: reserveStart(weapon) });
  }

  drop(weapon: number, x: number, y: number, z: number, tick: number, rareAmmo?: Rounds): void {
    if (this.dropped.length >= this.maxDropped) this.dropped.shift();
    // Let go over open water, it goes under (clients splash as it appears) and is gone in a few seconds: nothing to pick up.
    const sea = y < WATER_LEVEL + 0.5 && this.sim.physics.carGround(x, z).y < WATER_LEVEL;
    if (sea) {
      this.dropped.push({ id: this.nextDropId, weapon, x, y: WATER_LEVEL - SUNK_DEPTH, z, until: tick + SUNK_TICKS });
    } else this.dropped.push({
      id: this.nextDropId, weapon, x, y, z, until: tick + DROPPED_PICKUP_TICKS,
      ...(rareAmmo ? { rare: true, readyAt: tick + TICK_HZ, transfer: { ...rareAmmo, owner: 0, reclaimAt: 0 } } : {}),
    });
    this.advanceId();
  }

  private advanceId(): void {
    this.nextDropId = this.nextDropId >= 0xffff ? DROPPED_PICKUP_BASE : this.nextDropId + 1;
  }

  step(tick: number): void {
    this.tick = tick;
    for (const k of this.placed) if (k.back && tick >= k.back) k.back = 0;
    this.dropped = this.dropped.filter((k) => tick < k.until);
    for (const k of this.dropped) if (k.flight && tick >= k.flight.start + FLIGHT_TICKS) unset(k, 'flight');
    for (const [id, p] of this.sim.players) {
      if (isDead(p) || p.vehicle) continue;
      for (const k of this.placed) if (!k.back && near(p, k) && this.combat.give(id, k.weapon, tick)) k.back = tick + PICKUP_RESPAWN_TICKS;
      for (let i = this.dropped.length - 1; i >= 0; i--) {
        const k = this.dropped[i]!;
        if (k.flight || tick < (k.readyAt ?? 0) || k.y < WATER_LEVEL || !near(p, k)) continue;
        if (k.transfer) {
          if (p.down || !this.combat.zombies?.isPlaying(id) || (id === k.transfer.owner && tick < k.transfer.reclaimAt)) continue;
          const arms = this.combat.arms.get(id);
          if (!arms || !canAddWeapon(arms.owned, k.weapon, this.combat.zombies.pendingWeapon(id))) continue;
          const dx = k.x - p.x, dz = k.z - p.z;
          const d = Math.hypot(dx, dz);
          if (crossingBarricade(this.sim.physics.barricades, p, k.x, k.y, k.z, WEAPON_PICKUP_RADIUS)) continue;
          if (d > 0.01 && this.sim.physics.raycast(p.x, p.y + 0.6, p.z, dx / d, 0, dz / d, d)) continue;
        }
        if (this.combat.give(id, k.weapon, tick, k.transfer, k.rare)) this.dropped.splice(i, 1);
      }
    }
  }

  /** Everything lying on the ground now, for snapshots. */
  list(): WeaponPickup[] {
    const out: WeaponPickup[] = [];
    for (const k of this.placed) if (!k.back) out.push({ id: k.id, weapon: k.weapon, x: k.x, y: k.y, z: k.z });
    for (const { id, weapon, x, y, z, flight, rare } of this.dropped) {
      const pickup: WeaponPickup = { id, weapon, x, y, z };
      if (rare) pickup.rare = true;
      if (flight) {
        // Existing pickup snapshots carry the arc. Ammo and ownership stay server-side.
        const t = Math.max(0, this.tick - flight.start) / FLIGHT_TICKS;
        pickup.x = flight.x + (x - flight.x) * t;
        pickup.y = flight.y + (y - flight.y) * t + 2.4 * t * (1 - t);
        pickup.z = flight.z + (z - flight.z) * t;
      }
      out.push(pickup);
    }
    return out;
  }
}

function near(p: { x: number; y: number; z: number }, k: WeaponPickup): boolean {
  return Math.abs(p.y - k.y) < 1.5 && Math.hypot(p.x - k.x, p.z - k.z) <= WEAPON_PICKUP_RADIUS;
}
