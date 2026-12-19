import {
  FORT_COST, GEAR_USES, isDead, MAX_HEALTH, panelHP, PRIMARY_WEAPONS, reserveFull, serviceAction, TICK_HZ, utilityPowered,
  utilityRange, ZombieNotice, type FieldGear, type Simulation, type UtilityAction, type ZombieWaves,
} from '@game/shared';
import type { Barricades } from './barricades';
import { reachable } from './rescue-ground';
import type { SquadFund } from './squad-fund';
import type { Zombie, ZombieHost } from './zombies';

type StoredGun = NonNullable<ReturnType<NonNullable<ZombieHost['stowPrimary']>>>;

/** Server-only details follow the physical kit across packing and redeployment.
 * Snapshots only need the displayed primary, fuel, stock or signal state. */
export class SafehouseUtilities {
  power: readonly number[] = [];
  private guns = new WeakMap<FieldGear, StoredGun>();
  private until = new WeakMap<FieldGear, number>();
  private fuelTicks = new WeakMap<FieldGear, number>();

  constructor(private items: FieldGear[], private sim: Simulation, private panels: Barricades, private waves: ZombieWaves,
    private host: ZombieHost, private living: readonly Zombie[]) {
    panels.onBreach = (panel, tick) => {
      for (const g of this.items) {
        if (g.kind !== 'alarm' || g.packed || !utilityRange(g, panel, 12) || !this.powered(g)) continue;
        this.until.set(g, tick + 5 * TICK_HZ);
        this.signal(g, true);
      }
    };
  }

  private powered(g: FieldGear): boolean {
    return utilityPowered(g, this.items, this.power, this.waves.wave, this.waves.phase);
  }

  validate(id: number, action: UtilityAction, g: FieldGear): number {
    if (action !== serviceAction(g)) return ZombieNotice.TargetChanged;
    if (action === 'pressAmmo') {
      if (!this.powered(g)) return ZombieNotice.NoPower;
      const kit = this.host.kit?.(id);
      if (!kit || !reserveFull(kit.weapon)) return ZombieNotice.NeedsGun;
    }
    if (action === 'stow' && !PRIMARY_WEAPONS.includes(this.host.kit?.(id)?.weapon ?? -1)) return ZombieNotice.NeedsPrimary;
    return 0;
  }

  /** SurvivorCare rechecks reach, action, balance and generation in player order before committing. */
  complete(id: number, action: UtilityAction, g: FieldGear, squad: SquadFund, tick: number): number {
    const cost = FORT_COST[action];
    if (cost > squad.scrap) return ZombieNotice.ScrapPoor;
    if (action === 'stow') {
      const gun = this.host.stowPrimary?.(id, tick);
      if (!gun) return ZombieNotice.NeedsPrimary;
      this.guns.set(g, gun);
      g.remaining = PRIMARY_WEAPONS.indexOf(gun.weapon) + 1;
      this.waves.revision++;
      return ZombieNotice.Stowed;
    }
    if (action === 'retrieve') {
      const gun = this.guns.get(g);
      if (!gun || !this.host.retrievePrimary?.(id, gun, tick)) return ZombieNotice.NoSlot;
      this.guns.delete(g);
      g.remaining = 0;
      this.waves.revision++;
      return ZombieNotice.Retrieved;
    }
    if (action === 'pressAmmo') {
      const kit = this.host.kit?.(id);
      if (!kit || !this.host.refill?.(id, kit.weapon)) return ZombieNotice.AmmoFull;
      squad.spend(cost);
      this.waves.revision++;
      return ZombieNotice.Refilled;
    }
    if (!squad.spend(cost)) return ZombieNotice.ScrapPoor;
    g.remaining = GEAR_USES[g.kind];
    this.waves.revision++;
    return action === 'fuelKit' ? ZombieNotice.Powered : ZombieNotice.StationStocked;
  }

  private signal(g: FieldGear, on: boolean): void {
    if (g.remaining === Number(on)) return;
    g.remaining = Number(on);
    this.waves.revision++;
  }

  /** Sensor checks are staggered. The other stations service at most one target per second. */
  step(g: FieldGear, tick: number): void {
    if (g.kind === 'genset' && g.remaining) {
      const elapsed = (this.fuelTicks.get(g) ?? 0) + 1;
      // Batch fuel into five-second updates so active power never streams a per-tick packet.
      if (elapsed < 5 * TICK_HZ) this.fuelTicks.set(g, elapsed);
      else {
        this.fuelTicks.delete(g);
        g.remaining = Math.max(0, g.remaining - 5);
        this.waves.revision++;
      }
    } else if (g.kind === 'sensor' && (tick + g.id) % 10 === 0) {
      this.signal(g, this.powered(g) && this.living.some(z =>
        z.health > 0 && !(z.returnUntil && z.returnUntil > tick) && utilityRange(g, z, 9)));
    } else if (g.kind === 'alarm' && g.remaining && ((this.until.get(g) ?? 0) <= tick || !this.powered(g))) {
      this.signal(g, false);
    } else if (g.remaining && (tick + g.id) % TICK_HZ === 0) {
      if (g.kind === 'medStation' && this.powered(g)) this.treat(g);
      if (g.kind === 'repairStation' && this.powered(g)) this.repair(g);
    }
  }

  private treat(g: FieldGear): void {
    for (const p of this.sim.players.values()) {
      if (p.down || p.vehicle || isDead(p) || p.health === undefined || p.health >= MAX_HEALTH ||
        !utilityRange(g, p, 2.5) || !reachable(this.sim, this.panels, g, p)) continue;
      const amount = Math.min(5, g.remaining, MAX_HEALTH - p.health);
      p.health += amount;
      g.remaining -= Math.ceil(amount);
      this.waves.revision++;
      return;
    }
  }

  private repair(g: FieldGear): void {
    for (const p of this.panels.panels) {
      if (p.hp >= panelHP(p) || p.hp <= 0 || !utilityRange(g, p, 7) || this.panels.blocked(g, p, p)) continue;
      const x = p.x - g.x, z = p.z - g.z, d = Math.hypot(x, z);
      // Stop the ray just before the mounted panel. Never service a barrier through a wall.
      if (d > 0.3 && this.sim.physics.raycast(g.x, g.y + 0.9, g.z, x / d, 0, z / d, d - 0.3)) continue;
      p.hp = Math.min(panelHP(p), p.hp + 20);
      this.panels.change();
      g.remaining--;
      this.waves.revision++;
      return;
    }
  }
}
