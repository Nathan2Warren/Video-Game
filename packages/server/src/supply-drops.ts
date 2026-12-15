import {
  DROP_EXPIRY, DROP_FLIGHT, DROP_NOISE, BEACON_RADIUS, DROP_RETRY, DROP_SITES, dropSite, dropWave,
  PLAYER_RADIUS, slideBarricades, type DropSite, type DropState, type Simulation, type ZombieWaves,
} from '@game/shared';
import type { Barricades } from './barricades';
import { floor, type Feet } from './rescue-ground';

const upright = { x: 0, y: 0, z: 0, w: 1 };
const walker = { x: PLAYER_RADIUS, y: 0.65, z: PLAYER_RADIUS };
const landing = { x: 1.1, y: 12, z: 1.1 };
const distance = (a: Feet, b: Feet) => Math.hypot(a.x - b.x, a.z - b.z);

interface Approach {
  site: DropSite;
  from: Feet;
  vehicle: number;
  via?: Feet;
  length: number;
}

/** One optional delivery. No physics body, vehicle slot, spawn reservation or combatant. */
export class SupplyDrops {
  state: DropState | undefined;

  constructor(private readonly sim: Simulation, private readonly panels: Barricades,
    private readonly waves: ZombieWaves, private readonly occupants: () => Feet[],
    private readonly unsafe: (site: DropSite, tick: number) => boolean) {}

  private clear(site: DropSite, occupants: Feet[], tick: number): boolean {
    const { x, y, z } = site;
    if (this.unsafe(site, tick) || this.panels.overlaps(x, y, z, 1.1) ||
        this.sim.physics.airBlocked(-1, landing, x, y + 12.12, z, upright)) return false;
    // Include prone patients who are deliberately absent from the infected's target list.
    for (const p of this.sim.players.values()) if (Math.abs(p.y - y) < 2 && distance(site, p) < 1.15) return false;
    if (occupants.some(p => Math.abs(p.y - y) < 2 && distance(site, p) < 1.15)) return false;
    for (const dx of [-0.6, 0.6]) for (const dz of [-0.45, 0.45]) {
      if (floor(this.sim, { x: x + dx, y, z: z + dz }, 0.15) === null) return false;
    }
    return floor(this.sim, site, 0.15) !== null;
  }

  private walk(a: Feet, b: Feet, vehicle: number): boolean {
    const dx = b.x - a.x, dz = b.z - a.z;
    const [x, z] = slideBarricades(this.panels.panels, a.x, 0, a.z, b.x, b.z, PLAYER_RADIUS, 1.6);
    if (Math.abs(x - b.x) + Math.abs(z - b.z) > 0.001 ||
        this.sim.physics.sweepAir(vehicle || -1, walker, a.x, 0.83, a.z, upright, dx, 0, dz)) return false;
    const steps = Math.ceil(distance(a, b));
    for (let i = 0; i < steps; i++) {
      if (floor(this.sim, { x: a.x + dx * i / steps, y: 0, z: a.z + dz * i / steps }, 0.2) === null) return false;
    }
    return true;
  }

  /** Flat Harbor Key street grid. Try the direct line and both street corners, shortest first.
   * Only run the sweeps at dispatch or diversion, never in the per-infected loop. */
  private select(up: readonly { id: number }[], tick: number, occupants: Feet[], skip?: number): DropSite | undefined {
    const routes: Approach[] = [];
    for (const { id } of up) {
      const p = this.sim.players.get(id)!;
      if (Math.abs(p.y) > (p.vehicle ? 1.8 : 0.35)) continue;
      for (const site of DROP_SITES) {
        const length = distance(p, site);
        if (site.id === skip || length < 35 || length > 65) continue;
        const direct = { site, from: p, vehicle: p.vehicle, length };
        routes.push(direct);
        const along = Math.abs(site.x - p.x) + Math.abs(site.z - p.z);
        if (along > length && along <= 65) {
          routes.push({ ...direct, length: along, via: { x: site.x, y: 0, z: p.z } },
            { ...direct, length: along, via: { x: p.x, y: 0, z: site.z } });
        }
      }
    }
    routes.sort((a, b) => a.length - b.length || a.site.id - b.site.id);
    const clear = new Map<number, boolean>();
    for (const { site, from, vehicle, via } of routes) {
      if (!clear.has(site.id)) clear.set(site.id, this.clear(site, occupants, tick));
      if (!clear.get(site.id) || (via && !this.walk(from, via, vehicle))) continue;
      if (this.walk(via ?? from, site, vehicle)) return site;
    }
    return;
  }

  private set(state?: DropState): void {
    if (state === this.state) return;
    this.state = state;
    this.waves.revision++;
  }

  start(tick: number, up: readonly { id: number }[]): void {
    if (!dropWave(this.waves.wave)) return;
    const site = this.select(up, tick, this.occupants());
    if (site) this.set({ site: site.id, landsAt: tick + DROP_FLIGHT, rerouted: false, landed: false, opened: false });
  }

  /** Return true only for an actual wave-off, so a quiet expiry never announces another flight. */
  update(tick: number, up: readonly { id: number }[]): boolean {
    const d = this.state;
    if (!d || tick < d.landsAt) return false;
    if (d.landed) {
      if (tick >= d.landsAt + (d.opened ? DROP_NOISE : DROP_EXPIRY)) this.end();
      return false;
    }
    const occupants = this.occupants();
    if (this.clear(dropSite(d.site)!, occupants, tick)) {
      this.set({ ...d, landed: true });
      return false;
    }
    const alternate = !d.rerouted && this.select(up, tick, occupants, d.site);
    if (!alternate) {
      this.end();
      return true;
    }
    this.set({ ...d, site: alternate.id, landsAt: tick + DROP_RETRY, rerouted: true });
    return false;
  }

  beacon(tick: number, at?: Feet): DropSite | undefined {
    const d = this.state;
    if (!d?.landed || tick >= d.landsAt + DROP_NOISE) return;
    const site = dropSite(d.site)!;
    if (!at || (at.x - site.x) ** 2 + (at.z - site.z) ** 2 <= BEACON_RADIUS ** 2) return site;
  }

  target(id: number, generation: number): DropSite | undefined {
    const d = this.state;
    if (d?.landed && !d.opened && d.site === id && d.landsAt === generation) return dropSite(id);
  }

  open(tick: number): void {
    if (this.state && this.beacon(tick)) this.set({ ...this.state, opened: true });
    else this.end();
  }

  end(): void {
    this.set();
  }
}
