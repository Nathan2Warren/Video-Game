import {
  BARRICADE_HALF_DEPTH, BARRICADE_LIMIT, carAction, CARE_REACH, FORT_COST, fortAction, GEN_RADIUS,
  gearAction, fittings, mountedSite, operable, supportedSite, lastPowerWave, panelHP, PLAYER_RADIUS, powered, SHOPS, SOCKETS, ZombieNotice,
  type Barricade, type FortState, type Simulation, type Socket, type ZombieWaves,
} from '@game/shared';
import type { CareRequest } from './survivor-care';
import type { Barricades } from './barricades';
import type { SquadFund } from './squad-fund';
import type { ZombieHost } from './zombies';
import type { FieldEquipment } from './field-equipment';
export { blocksShop } from './fort-space';
import { CarForts } from './car-forts';
import { floor, type Feet } from './rescue-ground';

/** One authoritative set per run. Only installed items and the recipient's own
 * nearby car quote ride on the wave event. Sockets are authored in shared data. */
export class Fortifications {
  readonly cars: CarForts;
  readonly power = [0, 0, 0];
  private missing = 0;
  private checked = -1;

  constructor(private sim: Simulation, private panels: Barricades, private waves: ZombieWaves,
    private squad: SquadFund, private host: ZombieHost, private actors: () => readonly Feet[], readonly gear: FieldEquipment) {
    this.cars = new CarForts(sim, panels, waves, host);
  }

  state(id: number): FortState | undefined {
    const offer = this.cars.offers.get(id);
    if (!offer && !this.gear.items.length && !this.missing && !this.cars.fitted.size && !this.power.some(Boolean)) return;
    return { cars: Array.from(this.cars.fitted.values(), f => ({ ...f })), power: this.power.slice(),
      missing: this.missing, ...(this.gear.items.length ? { gear: this.gear.snapshot() } : {}), ...(offer ? { offer } : {}) };
  }

  reset(): void {
    this.cars.reset();
    this.gear.reset();
    this.power.fill(0);
    this.checked = -1;
    this.missing = 0;
  }

  private supported(s: Socket): boolean {
    const d = this.sim.destruction;
    const building = d.buildings.find(b => b.id === SHOPS[s.shop]!.building);
    if (!building) return false;
    if (s.kind !== 'board') {
      const ground = floor(this.sim, { ...s, y: 0 });
      if (ground === null || Math.abs(ground) > 0.14) return false;
    }
    return s.mounts.every(index => {
      const id = building.first + index;
      const c = d.chunk(id);
      return c && c.kind === 'wall' && c.storey === 0 && d.isAlive(id) &&
        Math.abs(c.x - s.x) < c.hx + 1 && Math.abs(c.z - s.z) < c.hz + 1;
    });
  }

  checkMounts(): void {
    const count = this.sim.destruction.order.length;
    if (count === this.checked) return;
    this.checked = count;
    let missing = 0;
    for (const s of SOCKETS) {
      if (this.supported(s)) continue;
      missing |= 1 << (s.id - 1);
      if (s.kind === 'generator') this.power[s.shop] = 0;
      const piece = this.panels.panels.find(p => p.socket === s.id);
      if (piece) this.panels.remove(piece);
    }
    for (const piece of [...this.panels.panels]) {
      if (!piece.socket || piece.socket <= SOCKETS.length) continue;
      const site = mountedSite(this.sim, piece.socket);
      if (!site || !supportedSite(this.sim, site) || !this.grounded(site)) this.panels.remove(piece);
    }
    if (missing !== this.missing) {
      this.missing = missing;
      this.waves.revision++;
    }
  }

  /** Only idle distant pursuers can be diverted. The lure never replaces an attack. */
  lure(p: Feet): Socket | undefined {
    let best = GEN_RADIUS + 1e-6;
    let choice: Socket | undefined;
    for (let i = 0; i < this.power.length; i++) {
      if (!powered(this.power[i]!, this.waves.wave, this.waves.phase)) continue;
      const pad = SOCKETS[i * 3 + 2]!;
      const d = Math.hypot(p.x - pad.x, p.z - pad.z);
      if (d <= best) { best = d; choice = pad; }
    }
    return choice;
  }

  private grounded(s: Feet & { yaw: number }): boolean {
    if (s.y < 0.2) return true;
    for (const dir of [-0.5, 0.5]) {
      const y = floor(this.sim, { x: s.x + dir * Math.sin(s.yaw), z: s.z + dir * Math.cos(s.yaw), y: s.y });
      if (y !== null && Math.abs(y - s.y) < 0.2) return true;
    }
    return false;
  }

  private crowded(s: Socket & { y?: number }): boolean {
    const turned = Math.abs(Math.sin(s.yaw)) > 0.5;
    const near = (p: Feet) => Math.abs(p.y - (s.y ?? 0)) < 2 &&
      Math.abs(turned ? p.z - s.z : p.x - s.x) < s.half + PLAYER_RADIUS &&
      Math.abs(turned ? p.x - s.x : p.z - s.z) < BARRICADE_HALF_DEPTH + PLAYER_RADIUS;
    for (const p of this.sim.players.values()) if (near(p)) return true;
    if (this.actors().some(near)) return true;
    // A car pushed into a missing storefront still blocks an installation.
    for (const v of this.sim.vehicles.values()) {
      if (Math.abs(v.y - (s.y ?? 0)) > 2 || Math.abs(v.x - s.x) > 5 || Math.abs(v.z - s.z) > 5) continue;
      const cos = Math.cos(v.yaw), sin = Math.sin(v.yaw);
      const dx = s.x - v.x, dz = s.z - v.z;
      const a = Math.abs(Math.cos(v.yaw - s.yaw)), b = Math.abs(Math.sin(v.yaw - s.yaw));
      if (Math.abs(dx * cos - dz * sin) < 1 + s.half * a + 0.27 * b &&
          Math.abs(dx * sin + dz * cos) < 2.5 + s.half * b + 0.27 * a) return true;
    }
    return false;
  }

  /** Use the near face, so both sides of a closed door and intact glazing work.
   * Ignore only the target panel. Never reach through the adjacent wall. */
  private reach(p: Feet, at: Feet, piece?: Barricade): boolean {
    const dx = at.x - p.x, dz = at.z - p.z;
    const d = Math.hypot(dx, dz);
    if (Math.hypot(d, at.y - p.y) > CARE_REACH) return false;
    if (this.panels.blocked(p, at, piece)) return false;
    return d <= 0.24 || !this.sim.physics.raycast(p.x, p.y + 0.9, p.z, dx / d, 0, dz / d, d - 0.24);
  }

  validate(id: number, p: Feet, q: CareRequest, starting: boolean): number {
    const a = q.care;
    if (!fortAction(a)) return ZombieNotice.TargetChanged;
    // Free interactions identify a unique kit. Other players can spend during the hold.
    if (gearAction(a) && !FORT_COST[a]) {
      if (q.runId !== this.waves.runId) return ZombieNotice.StaleOrder;
    } else if (!this.squad.current(q.runId, q.purchases)) return ZombieNotice.StaleOrder;
    if (this.squad.scrap < FORT_COST[a]) return ZombieNotice.ScrapPoor;
    if (gearAction(a)) return this.cars.escort ? ZombieNotice.TargetChanged : this.gear.validate(id, q, starting);
    if (carAction(a)) return this.cars.validate(p, q);
    const list = this.panels.panels;
    if (a === 'dismantle' || (a === 'toggle' || a === 'crank') || a === 'repair') {
      const piece = list.find(b => b.id === q.target);
      if (!piece || q.generation !== ((a === 'toggle' || a === 'crank') ? piece.id * 2 + Number(!!piece.open) : piece.id)) return ZombieNotice.TargetChanged;
      if (!this.reach(p, piece, piece)) return ZombieNotice.OutOfReach;
      if (a === 'repair' && piece.hp === panelHP(piece)) return ZombieNotice.BarricadeFull;
      if (a === 'toggle' || a === 'crank') {
        const s = SOCKETS[(piece.socket ?? 0) - 1] ?? mountedSite(this.sim, piece.socket ?? 0);
        if (!s || !operable(piece) || (a === 'crank') !== (piece.style === 'security' || piece.style === 'gate')) return ZombieNotice.TargetChanged;
        if (piece.open && this.crowded(s)) return ZombieNotice.DoorBusy;
      }
      return 0;
    }
    const custom = mountedSite(this.sim, q.target);
    const s = custom ?? SOCKETS[q.target - 1];
    if (!s || (custom ? !supportedSite(this.sim, custom) : this.missing & (1 << (s.id - 1)))) return ZombieNotice.NoMount;
    if (s.kind === 'generator' ? a !== 'generator' && a !== 'refuel' :
      !(custom?.options ?? fittings(s)).some(option => option === a)) return ZombieNotice.TargetChanged;
    if (list.some(b => b.socket === s.id)) return ZombieNotice.AlreadyFitted;
    if (!this.reach(p, custom ?? { ...s, y: 0 })) return ZombieNotice.OutOfReach;
    if (custom && !this.grounded(custom)) return ZombieNotice.NoMount;
    if (a === 'ladder' && custom) {
      const dx = Math.sin(s.yaw), dz = Math.cos(s.yaw);
      const x = s.x + dx * 0.61, z = s.z + dz * 0.61;
      const ground = this.sim.physics.raycast(x, custom.y + 0.2, z, 0, -1, 0, custom.y + 0.4);
      if (!ground || Math.abs(ground.t - custom.y - 0.2) > 0.15) return ZombieNotice.NoMount;
    }
    if (s.kind === 'generator') {
      if (q.generation !== lastPowerWave(this.waves.wave, this.waves.phase)) return ZombieNotice.TargetChanged;
      const end = this.power[s.shop]!;
      if (a === 'refuel' ? !end || powered(end, this.waves.wave, this.waves.phase) : !!end) return ZombieNotice.AlreadyFitted;
    } else {
      if (s.id !== q.generation) return ZombieNotice.TargetChanged;
      if (list.length >= BARRICADE_LIMIT) return ZombieNotice.PanelLimit;
    }
    if (a !== 'refuel' && this.crowded(s)) return ZombieNotice.DoorBusy;
    return 0;
  }

  /** Called immediately after revalidation, in player ID order. No other spend between these steps. */
  complete(id: number, q: CareRequest, tick: number): number {
    const a = q.care;
    if (!fortAction(a)) return ZombieNotice.TargetChanged;
    if (gearAction(a)) return this.gear.complete(id, q, tick, this.squad);
    if (FORT_COST[a] && !this.squad.spend(FORT_COST[a])) return ZombieNotice.ScrapPoor;
    if (carAction(a)) this.cars.fit(q);
    else if ((a === 'toggle' || a === 'crank') || a === 'dismantle' || a === 'repair') {
      const piece = this.panels.panels.find(b => b.id === q.target)!;
      if (a === 'dismantle') {
        this.panels.remove(piece);
        this.gear.checkSupport();
        return ZombieNotice.Dismantled;
      }
      this.panels.change();
      if (a === 'toggle' || a === 'crank') {
        piece.open = !piece.open;
        return piece.open ? ZombieNotice.Opened : ZombieNotice.Closed;
      }
      piece.hp = panelHP(piece);
      return ZombieNotice.Repaired;
    } else {
      const custom = mountedSite(this.sim, q.target);
      const s = custom ?? SOCKETS[q.target - 1]!;
      if (s.kind === 'generator') {
        this.power[s.shop] = q.generation;
        return ZombieNotice.Powered;
      }
      const options = custom?.options ?? fittings(s);
      if (custom?.pane !== undefined && (a === 'ladder' || a === 'door' || a === 'security')) this.host.openPane?.(custom.pane);
      this.panels.mount(s, options.find(option => option === a));
    }
    return ZombieNotice.Fitted;
  }
}
