import {
  acceptsMount, ceilingY, isPanelGear,
  blocksGear, blocksShop, CARE_REACH, FORT_COST, GEAR_CAP, GEAR_LIMIT, GEAR_USES, gearHalfDepth as depth, gearHalfSpan as span, gearKind, gearSite,
  gearClearance, PACKABLE, PLAYER_RADIUS, reserveFull, SUPPLY_SITES, TICK_HZ, ZOMBIE_SHOP, ZombieNotice,
  type FieldGear, type GearKind, type Simulation, type ZombieWaves,
} from '@game/shared';
import { ceilingSupported, SafehouseTraps } from './safehouse-traps';
import type { CareRequest } from './survivor-care';
import type { Barricades } from './barricades';
import { floor, reachable, type Feet } from './rescue-ground';
import type { SquadFund } from './squad-fund';
import type { Zombie, ZombieHost } from './zombies';

type Site = ReturnType<typeof gearSite>;

function near(g: Site, p: Feet, pad: number): boolean {
  const x = p.x - g.x, z = p.z - g.z;
  if (Math.abs(g.y - p.y) > 1.5 || Math.abs(x) > 2 + pad || Math.abs(z) > 2 + pad) return false;
  const c = Math.cos(g.yaw), s = Math.sin(g.yaw);
  return Math.abs(x * c - z * s) < span(g.kind) + pad && Math.abs(x * s + z * c) < depth(g.kind) + pad;
}

function supported(sim: Simulation, g: Site): boolean {
  if (g.kind === 'ceilingTurret') return ceilingSupported(sim, g);
  const c = Math.cos(g.yaw), s = Math.sin(g.yaw);
  for (const a of [-span(g.kind), span(g.kind)]) for (const b of [-depth(g.kind), depth(g.kind)]) {
    const y = floor(sim, { x: g.x + a * c + b * s, y: g.y, z: g.z - a * s + b * c }, 0.14);
    if (y === null || Math.abs(y - g.y) > 0.14) return false;
  }
  return true;
}

/** Low equipment is traversable. Only the existing panels affect collision or pathfinding. */
export class FieldEquipment {
  readonly items: FieldGear[] = [];
  private nextId = 1;
  private geometry = -1;
  private panelsAt = -1;
  private activeTicks = 0;
  private readonly traps: SafehouseTraps;

  constructor(private sim: Simulation, private panels: Barricades, private waves: ZombieWaves,
    private host: ZombieHost, private actors: () => readonly Feet[], private living: readonly Zombie[],
    private damage: (id: number, amount: number, tick: number, owner: number) => void,
    stun: (id: number, tick: number) => void) {
    this.traps = new SafehouseTraps(sim, panels, living, this.items, damage, item => this.consume(item));
    panels.onStrike = (panel, attacker, tick) => {
      const g = this.items.find(item => item.panel === panel.id);
      if (!g) return;
      if (g.kind === 'shockBars') stun(attacker, tick);
      this.damage(attacker, g.kind === 'spikeWall' ? 28 : g.kind === 'shockBars' ? 20 : 40, tick, g.owner);
      this.consume(g);
    };
    panels.blocksGear = panel => blocksGear(panel, this.items);
  }

  reset(): void {
    this.items.length = 0;
    this.geometry = this.panelsAt = -1;
    this.activeTicks = 0;
    this.nextId = 1;
  }

  snapshot(): FieldGear[] { return this.items.map(g => ({ ...g })); }

  private remove(g: FieldGear): void {
    this.items.splice(this.items.indexOf(g), 1);
    this.waves.revision++;
  }

  private consume(g: FieldGear): void {
    if (--g.remaining === 0) this.remove(g);
    else this.waves.revision++;
  }

  /** A collapsed floor or a demolished panel takes its equipment with it. */
  checkSupport(): void {
    if (!this.items.length) return;
    const count = this.sim.destruction.order.length;
    if (count === this.geometry && this.panelsAt === this.panels.revision) return;
    for (let i = this.items.length - 1; i >= 0; i--) {
      const g = this.items[i]!;
      if (g.packed) continue;
      if (g.panel ? !this.panels.panels.some(p => p.id === g.panel) : this.geometry !== count && !supported(this.sim, g)) this.remove(g);
    }
    this.geometry = count;
    this.panelsAt = this.panels.revision;
  }

  private site(id: number, kind: GearKind, yaw: number | undefined): Site | number {
    if (yaw === undefined) return ZombieNotice.TargetChanged;
    const p = this.sim.players.get(id)!;
    const g = gearSite(kind, p, yaw);
    const y = floor(this.sim, g, 0.25);
    if (y === null || Math.abs(y - p.y) > 0.25) return ZombieNotice.BarricadeBlocked;
    g.y = Math.fround(y);
    const half = span(kind), thick = depth(kind), radius = gearClearance(kind);
    if (blocksShop(g, half, thick) || Math.abs(y) < 1.6 && [...SUPPLY_SITES, ...ZOMBIE_SHOP].some(
      spot => Math.hypot(spot.x - g.x, spot.z - g.z) < 1.4 + radius)) return ZombieNotice.RouteBlocked;
    if (!reachable(this.sim, this.panels, p, g)) return ZombieNotice.BarricadeBlocked;
    if (kind === 'ceilingTurret') {
      const ceiling = ceilingY(this.sim, g);
      if (ceiling === undefined || ceiling - g.y < 2.6) return ZombieNotice.NoMount;
      g.y = ceiling;
      if (!ceilingSupported(this.sim, g) || this.items.some(o => !o.packed && near(o, g, radius)) ||
          this.sim.physics.airBlocked(-1, { x: half, y: 0.35, z: thick }, g.x, g.y - 0.39, g.z,
            { x: 0, y: Math.sin(g.yaw / 2), z: 0, w: Math.cos(g.yaw / 2) })) return ZombieNotice.BarricadeBlocked;
      return g;
    }
    if (!supported(this.sim, g) ||
        this.panels.overlaps(g.x, g.y, g.z, radius) ||
        this.items.some(o => !o.packed && !o.panel && near(o, g, radius + 0.12)) ||
        this.sim.physics.airBlocked(-1, { x: half, y: 0.62, z: thick }, g.x, y + 0.7, g.z,
          { x: 0, y: Math.sin(g.yaw / 2), z: 0, w: Math.cos(g.yaw / 2) })) return ZombieNotice.BarricadeBlocked;
    // The prey list omits downed teammates, who still need space for a rescue.
    for (const player of this.sim.players.values()) if (near(g, player, PLAYER_RADIUS)) return ZombieNotice.GearOccupied;
    if (this.actors().some(a => near(g, a, PLAYER_RADIUS))) return ZombieNotice.GearOccupied;
    return g;
  }

  /** Hold checks are cheap. Only probe a proposed floor on entry and again at commit. */
  validate(id: number, q: CareRequest, starting: boolean): number {
    const p = this.sim.players.get(id)!;
    const a = q.care;
    if (q.generation !== q.target) return ZombieNotice.TargetChanged;
    if (gearKind(a)) {
      if (this.items.length >= GEAR_LIMIT || this.items.filter(g => g.kind === a).length >= GEAR_CAP[a]) return ZombieNotice.GearLimit;
      if (isPanelGear(a)) {
        const panel = this.panels.panels.find(b => b.id === q.target && acceptsMount(a, b));
        if (!panel) return ZombieNotice.TargetChanged;
        if (this.items.some(g => g.panel === panel.id)) return ZombieNotice.AlreadyFitted;
        const dx = panel.x - p.x, dz = panel.z - p.z;
        const d = Math.hypot(dx, dz);
        if (Math.hypot(d, panel.y - p.y) > CARE_REACH || this.panels.blocked(p, panel, panel) ||
            d > 0.3 && this.sim.physics.raycast(p.x, p.y + 0.9, p.z, dx / d, 0, dz / d, d - 0.3)) return ZombieNotice.OutOfReach;
        return 0;
      }
      if (q.target !== 1) return ZombieNotice.TargetChanged;
      const site = starting && this.site(id, a, q.placementYaw);
      return typeof site === 'number' ? site : 0;
    }
    const g = this.items.find(item => item.id === q.target);
    if (!g || g.packed !== (a === 'deploy')) return ZombieNotice.TargetChanged;
    if (a === 'detonate') return (g.kind === 'remote' || (g.kind === 'oil' && g.remaining === 2)) &&
      this.waves.phase === 'wave' ? 0 : ZombieNotice.TargetChanged;
    if (a === 'deploy') {
      const site = starting && this.site(id, g.kind, q.placementYaw);
      return typeof site === 'number' ? site : 0;
    }
    if ((a === 'pack' && !PACKABLE.includes(g.kind)) || (a === 'resupply' && g.kind !== 'ammoBox')) return ZombieNotice.TargetChanged;
    if (Math.hypot(g.x - p.x, g.y - p.y, g.z - p.z) > CARE_REACH || !reachable(this.sim, this.panels, p, g)) return ZombieNotice.OutOfReach;
    if (a === 'resupply') {
      const kit = this.host.kit?.(id);
      return kit && reserveFull(kit.weapon) ? 0 : ZombieNotice.NeedsGun;
    }
    return a === 'pack' ? 0 : ZombieNotice.TargetChanged;
  }

  /** SurvivorCare revalidates the run, wallet, range and target in player order immediately before this call. */
  complete(id: number, q: CareRequest, tick: number, squad: SquadFund): number {
    const a = q.care;
    const item = this.items.find(g => g.id === q.target);
    if (a === 'detonate') {
      if (item!.kind === 'oil') this.traps.trigger(item!, this.activeTicks);
      else this.burst(item!, tick);
      return ZombieNotice.Detonated;
    }
    if (a === 'resupply') {
      const kit = this.host.kit?.(id);
      if (!kit || !this.host.refill?.(id, kit.weapon)) return ZombieNotice.AmmoFull;
      this.consume(item!);
      return ZombieNotice.Refilled;
    }
    if (a === 'pack') {
      item!.id = this.nextId++;
      item!.packed = true;
      this.waves.revision++;
      return ZombieNotice.Packed;
    }
    const kind = a === 'deploy' ? item!.kind : a;
    if (!gearKind(kind)) return ZombieNotice.TargetChanged;
    const panel = isPanelGear(kind) ? this.panels.panels.find(p => p.id === q.target) : undefined;
    const site = panel ?? this.site(id, kind, q.placementYaw);
    if (typeof site === 'number') return site;
    if (a !== 'deploy' && !squad.spend(FORT_COST[kind])) return ZombieNotice.ScrapPoor;
    const { x, y, z, yaw } = site;
    const g: FieldGear = { id: this.nextId++, kind, owner: id, x, y, z, yaw, packed: false, panel: panel?.id ?? 0,
      remaining: a === 'deploy' ? item!.remaining : GEAR_USES[kind] };
    if (a === 'deploy') this.items[this.items.indexOf(item!)] = g;
    else this.items.push(g);
    this.waves.revision++;
    return ZombieNotice.Deployed;
  }

  /** Only called from the ordinary, distant, non-closing pursuit path. */
  lure(z: Zombie, tick: number): FieldGear | undefined {
    if (!this.items.length) return;
    // Stagger line-of-sight probes across the crowd. Packing or moving a unit
    // invalidates its id immediately, even between probes.
    if ((tick + z.id) % 6) return z.decoy ? this.items.find(g => g.id === z.decoy) : undefined;
    let best = 24 ** 2;
    let speaker: FieldGear | undefined;
    for (const g of this.items) {
      if (g.kind !== 'speaker' || g.packed || Math.abs(g.y - z.y) > 1.4) continue;
      const d = (g.x - z.x) ** 2 + (g.z - z.z) ** 2;
      if (d >= best || !reachable(this.sim, this.panels, g, z)) continue;
      best = d;
      speaker = g;
    }
    z.decoy = speaker?.id ?? 0;
    return speaker;
  }

  private burst(g: FieldGear, tick: number): void {
    this.remove(g);
    this.host.blast?.(g.x, g.y + 0.25, g.z);
    const radius = g.kind === 'remote' ? 5 : 3.5;
    for (const z of this.living) {
      if (z.health <= 0 || (z.returnUntil ?? 0) > tick) continue;
      const d = Math.hypot(z.x - g.x, z.y - g.y, z.z - g.z);
      if (d < radius && reachable(this.sim, this.panels, g, z)) this.damage(z.id, Math.ceil(155 - 85 * d / radius), tick, g.owner);
    }
  }

  private fire(g: FieldGear, tick: number): void {
    const ceiling = g.kind === 'ceilingTurret';
    // reachable() traces from torso height. Offset the origin to the suspended muzzle.
    const origin = ceiling ? { x: g.x, y: g.y - 1.39, z: g.z } : g;
    const sin = Math.sin(g.yaw), cos = Math.cos(g.yaw);
    let target: Zombie | undefined;
    let best = (ceiling ? 12 : 16) ** 2;
    for (const z of this.living) {
      if (z.health <= 0 || (z.returnUntil ?? 0) > tick ||
          (ceiling ? z.y >= origin.y || g.y - z.y > 7.7 : Math.abs(z.y - g.y) > 1.5)) continue;
      const x = g.x - z.x, depth = g.z - z.z;
      const d = x * x + depth * depth;
      if (d >= best || (!ceiling && x * sin + depth * cos < Math.sqrt(d) * 0.5) ||
          !reachable(this.sim, this.panels, origin, z)) continue;
      best = d;
      target = z;
    }
    if (!target) return;
    this.host.shot({ shooter: 0, from: [g.x, origin.y + 0.85, g.z], to: [target.x, target.y + 0.85, target.z], target: target.id, head: false });
    this.damage(target.id, 24, tick, g.owner);
    this.consume(g);
  }

  step(tick: number): void {
    if (!this.items.length) return;
    this.activeTicks++;
    for (let i = this.items.length - 1; i >= 0; i--) {
      const g = this.items[i]!;
      if (g.packed) continue;
      if (g.kind === 'oil' || g.kind === 'tripwire') this.traps.timed(g, tick, this.activeTicks);
      if (g.kind === 'flameTrap') this.traps.spray(g, tick, this.activeTicks);
      if ((g.kind === 'turret' || g.kind === 'ceilingTurret') && (tick + g.id) % 8 === 0) this.fire(g, tick);
      if (g.kind === 'speaker' && this.activeTicks % TICK_HZ === 0) this.consume(g);
      if ((g.kind !== 'proximity' && g.kind !== 'wire') || (tick + g.id) % 3) continue;
      for (const z of this.living) {
        if (z.health <= 0 || (z.returnUntil ?? 0) > tick || z.falling || z.lift) continue;
        if (g.kind === 'wire') {
          if ((z.snaredUntil ?? 0) > tick || !near(g, z, 0.25) || !reachable(this.sim, this.panels, g, z)) continue;
          z.snaredUntil = tick + Math.round(1.5 * TICK_HZ);
          this.consume(g);
          if (!g.remaining) break;
        } else if (near(g, z, 0.8) && reachable(this.sim, this.panels, g, z)) {
          this.burst(g, tick);
          break;
        }
      }
    }
  }
}
